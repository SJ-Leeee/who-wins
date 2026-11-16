// PvP 심리전: 매 라운드 두 사람이 동시에 행동을 고르고, 행동의 상성 + 스탯으로 결과가 나온다.
// 결과는 관전 모드와 같은 공방(Exchange) 형식이라 같은 3D 무대가 그대로 재생한다.
// 순수 함수 + 시드 난수라서, 두 기기가 같은 입력으로 계산하면 같은 결과가 나온다 (서버가 판정할 필요 없음).
//
// 상성 요약
//   잽    : 강타·주특기보다 먼저 닿는다 / 회피를 따라가 맞힌다 / 가드에는 막힌다
//   강타  : 가드를 뚫고 피해를 준다 / 회피당하면 반격을 맞는다 / 잽에 선수를 뺏긴다
//   가드  : 잽을 막고 기력을 회복한다 / 강타에는 깎인다
//   회피  : 강타·주특기를 피하고 반격한다 / 잽에는 잡힌다
//   주특기: 투지 3칸을 모아야 쓴다. 강타의 강화판 (피해 1.5배, 상대 체력이 낮으면 한 방 KO 가능)
import { MOVES, type MoveId } from './moves';
import type { Rng } from './rng';
import { baseDamage, bodyHitBonus, specialKoChance, weightedMove, type Exchange, type Fighter, type Strike } from './sim';

export type DuelAction = 'jab' | 'heavy' | 'guard' | 'dodge' | 'special';
export const DUEL_ACTIONS: DuelAction[] = ['jab', 'heavy', 'guard', 'dodge', 'special'];
export const ACTION_INFO: Record<DuelAction, { label: string; cost: number; hint: string }> = {
  jab: { label: '잽', cost: 10, hint: '빠르다. 강타보다 먼저 닿고 회피도 잡는다' },
  heavy: { label: '강타', cost: 22, hint: '가드를 뚫는다. 피하면 반격당한다' },
  guard: { label: '가드', cost: 0, hint: '잽을 막고 기력 회복' },
  dodge: { label: '회피', cost: 8, hint: '강타를 피하고 반격' },
  special: { label: '주특기', cost: 30, hint: '투지 3칸 필요. 큰 한 방' },
};
export const DUEL_MAX_ROUNDS = 12;
export const FOCUS_MAX = 3;
const DUEL_DAMAGE = 1.35;
const HEAVY_MOVES: MoveId[] = ['hook', 'upper', 'kick', 'round'];

export interface DuelState {
  /** 끝난 라운드 수 */
  round: number;
  hp: [number, number];
  /** 기력 0~100. 행동마다 쓰고 매 라운드 조금 회복. 모자란 채로 공격하면 약해진다 */
  sp: [number, number];
  /** 투지 0~3. 공방에서 이득을 볼 때마다 1칸. 3칸이면 주특기 */
  focus: [number, number];
  /** 다음 라운드 내 공격의 명중 보정 (블로킹 후 반격, 접근 저지) */
  edge: [number, number];
  last: [DuelAction | null, DuelAction | null];
  over: { winner: 0 | 1; method: 'KO' | '판정' } | null;
}

export interface RoundResult {
  state: DuelState;
  exchanges: Exchange[];
  /** 이번 라운드에 일어난 일 (화면 자막용) */
  notes: string[];
}

export function initialDuel(): DuelState {
  return { round: 0, hp: [100, 100], sp: [100, 100], focus: [0, 0], edge: [0, 0], last: [null, null], over: null };
}

/** 고를 수 있는 행동인가. 주특기만 조건이 있다 (기력이 모자라도 공격은 할 수 있지만 약해진다) */
export function canUse(state: DuelState, who: 0 | 1, action: DuelAction): boolean {
  return action !== 'special' || state.focus[who] >= FOCUS_MAX;
}

const isAttack = (a: DuelAction) => a === 'jab' || a === 'heavy' || a === 'special';
const clamp01 = (v: number) => Math.max(0.05, Math.min(0.95, v));

export function resolveRound(prev: DuelState, fighters: [Fighter, Fighter], chosen: [DuelAction, DuelAction], rng: Rng): RoundResult {
  const st: DuelState = { ...prev, hp: [...prev.hp], sp: [...prev.sp], focus: [...prev.focus], edge: [0, 0], last: [...chosen], round: prev.round + 1, over: null };
  // 못 쓰는 주특기를 보냈으면 강타로 바꾼다 (조작된 입력 방어)
  const act = chosen.map((a, i) => (canUse(prev, i as 0 | 1, a) ? a : 'heavy')) as [DuelAction, DuelAction];
  const exchanges: Exchange[] = [];
  const notes: string[] = [];
  const name = (i: number) => fighters[i].name;
  const tired = [0, 1].map((i) => prev.sp[i] < ACTION_INFO[act[i]].cost);
  const gained = [false, false];
  const gain = (i: number) => {
    if (gained[i]) return;
    gained[i] = true;
    st.focus[i] = Math.min(FOCUS_MAX, st.focus[i] + 1);
  };
  let ended = false;

  for (const i of [0, 1] as const) {
    st.sp[i] = Math.max(0, st.sp[i] - ACTION_INFO[act[i]].cost);
    if (act[i] === 'special') st.focus[i] = 0;
  }

  const pickMove = (i: 0 | 1): MoveId => {
    const f = fighters[i];
    if (act[i] === 'special') return f.special;
    if (act[i] === 'jab') return 'jab';
    const pool: Partial<Record<MoveId, number>> = {};
    for (const m of HEAVY_MOVES) pool[m] = f.moves[m] || 0.2;
    return weightedMove(pool, rng);
  };

  /** 타격 하나를 적용한다. KO 면 true */
  const land = (atk: 0 | 1, move: MoveId, result: Strike['result'], opt: { mul?: number; chip?: number; first?: boolean } = {}): Strike => {
    const def = (1 - atk) as 0 | 1;
    const A = fighters[atk], D = fighters[def];
    const abl = A.ability?.id;
    let dmg = 0;
    let ability: string | null = null;
    if (result !== 'slip') {
      dmg = baseDamage(move, A, D, rng) * DUEL_DAMAGE * (opt.mul ?? 1) * (tired[atk] ? 0.6 : 1);
      if (abl === 'windup' && act[atk] !== 'jab') {
        dmg *= 1.35;
        ability = 'windup';
      }
      if (abl === 'breakthrough' && opt.first) {
        dmg *= 1.2;
        ability = 'breakthrough';
      }
      if (result === 'block') {
        const through = abl === 'guard_break' ? 0.6 : (opt.chip ?? 0);
        if (abl === 'guard_break') ability = 'guard_break';
        dmg = Math.max(1, dmg * through);
      }
      dmg = Math.round(dmg);
    }
    const special = result === 'hit' && move === A.special;
    let specialKO = false;
    if (special && act[atk] === 'special' && rng() < specialKoChance(A, D, st.hp[def]) * 2) {
      specialKO = true;
      dmg = Math.max(dmg, st.hp[def]);
    }
    if (result === 'hit' && abl === 'keep_out') {
      ability = 'keep_out';
      st.edge[def] -= 0.12;
    }
    st.hp[def] = Math.max(0, st.hp[def] - dmg);
    const ko = st.hp[def] <= 0;
    if (ko) {
      ended = true;
      st.over = { winner: atk, method: 'KO' };
    }
    return { move, result, dmg, ko, special, specialKO, ability };
  };

  const hitChance = (atk: 0 | 1, base: number) => {
    const A = fighters[atk], D = fighters[1 - atk];
    return clamp01(base + (A.speed - D.speed) * 0.4 + bodyHitBonus(A, D) + prev.edge[atk] - (tired[atk] ? 0.2 : 0) + (A.ability?.id === 'pace_control' && prev.hp[atk] <= 30 ? 0.1 : 0));
  };

  /** atk 의 공격을 상대의 방어 행동(또는 무방비)에 대고 푼다 */
  const attackInto = (atk: 0 | 1, shaken: number, first: boolean) => {
    const def = (1 - atk) as 0 | 1;
    const reply = act[def];
    const move = pickMove(atk);
    const quick = act[atk] === 'jab';
    const strikes: Strike[] = [];
    const push = (counter = false, who: 0 | 1 = atk, list = strikes) => exchanges.push({ attacker: who, counter, strikes: list });

    if (reply === 'guard') {
      // 가드: 잽은 막힌다. 강타는 가드 위로 깎고 들어간다
      strikes.push(land(atk, move, 'block', { chip: quick ? 0 : act[atk] === 'special' ? 0.5 : 0.35, first }));
      push();
      if (quick) {
        gain(def);
        notes.push(`${name(def)} 가드 성공`);
        if (fighters[def].ability?.id === 'block_counter') st.edge[def] += 0.2;
      } else {
        notes.push(`${name(atk)}의 ${MOVES[move].label}, 가드를 깎아냅니다`);
      }
      return;
    }
    if (reply === 'dodge') {
      if (quick) {
        // 잽은 빨라서 피하려는 상대를 따라간다
        const ok = rng() < hitChance(atk, 0.72);
        strikes.push(land(atk, move, ok ? 'hit' : 'slip', { first }));
        push();
        if (ok) {
          gain(atk);
          notes.push(`${name(atk)}의 잽이 회피를 잡았다`);
        }
        return;
      }
      const slipped = rng() < clamp01(0.85 - (fighters[atk].speed - fighters[def].speed) * 0.3 + (tired[def] ? -0.2 : 0));
      strikes.push(land(atk, move, slipped ? 'slip' : 'hit', { mul: act[atk] === 'special' ? 1.5 : 1, first }));
      push();
      if (!slipped) {
        gain(atk);
        return;
      }
      gain(def);
      notes.push(`${name(def)} 회피 후 반격`);
      // 큰 공격을 헛친 상대에게 반격 한 방
      const back = rng() < hitChance(def, 0.82);
      const counterMove: MoveId = fighters[def].special === 'jab' ? 'cross' : rng() < 0.5 ? 'cross' : 'hook';
      exchanges.push({ attacker: def, counter: true, strikes: [land(def, counterMove, back ? 'hit' : 'slip', { mul: 1.25 })] });
      return;
    }
    // 상대도 공격 중이거나 이미 맞고 흔들린 상태: 순수 명중 굴림
    const ok = rng() < hitChance(atk, (quick ? 0.7 : 0.62) - shaken - (fighters[atk].ability?.id === 'windup' && !quick ? 0.08 : 0));
    strikes.push(land(atk, move, ok ? 'hit' : 'slip', { mul: act[atk] === 'special' ? 1.5 : 1, first }));
    if (ok) gain(atk);
    // 잽이 맞으면 크로스까지 이어 친다
    if (ok && quick && !ended && rng() < fighters[atk].combo * 0.6 + 0.25) {
      strikes.push(land(atk, 'cross', rng() < hitChance(atk, 0.6) ? 'hit' : 'slip'));
    }
    push();
  };

  const attackers = ([0, 1] as const).filter((i) => isAttack(act[i]));
  if (attackers.length === 0) {
    notes.push('서로 지켜봅니다');
  } else if (attackers.length === 1) {
    attackInto(attackers[0], 0, true);
  } else {
    // 둘 다 공격: 잽이 강타보다 먼저, 같은 종류면 빠른 쪽이 먼저
    const quick = [act[0] === 'jab', act[1] === 'jab'];
    let first: 0 | 1;
    if (quick[0] !== quick[1]) first = quick[0] ? 0 : 1;
    else first = rng() < 0.5 + (fighters[0].speed - fighters[1].speed) * 0.8 ? 0 : 1;
    const second = (1 - first) as 0 | 1;
    if (quick[0] !== quick[1]) notes.push(`${name(first)}의 잽이 먼저 닿는다`);
    const before = st.hp[second];
    attackInto(first, 0, true);
    if (!ended) {
      // 먼저 맞은 쪽은 흔들린 채로 친다 (강타에 맞았으면 더 크게)
      const took = before - st.hp[second];
      attackInto(second, took <= 0 ? 0 : quick[first] ? 0.1 : 0.25, false);
    }
  }

  // 기력 회복: 가드하면 크게, 아니면 조금. 체력 스탯이 높을수록 잘 회복한다
  for (const i of [0, 1] as const) {
    let rec = (act[i] === 'guard' ? 22 : 8) * fighters[i].stamina;
    if (fighters[i].ability?.id === 'pace_control' && st.sp[i] <= 30) rec *= 1.5;
    st.sp[i] = Math.min(100, Math.round(st.sp[i] + rec));
  }
  if (!st.over && st.round >= DUEL_MAX_ROUNDS) {
    const winner: 0 | 1 = st.hp[0] !== st.hp[1] ? (st.hp[0] > st.hp[1] ? 0 : 1) : st.sp[0] >= st.sp[1] ? 0 : 1;
    st.over = { winner, method: '판정' };
  }
  return { state: st, exchanges, notes };
}

/** 연습 상대(CPU)의 선택. 상대가 직전에 한 행동의 천적을 가끔 고른다 */
export function botAction(state: DuelState, me: 0 | 1, rng: Rng): DuelAction {
  if (canUse(state, me, 'special') && rng() < 0.45) return 'special';
  if (state.sp[me] < 15) return rng() < 0.7 ? 'guard' : 'jab';
  const their = state.last[1 - me];
  if (their && rng() < 0.3) {
    const answer: Record<DuelAction, DuelAction> = { jab: 'guard', heavy: 'dodge', special: 'dodge', guard: 'heavy', dodge: 'jab' };
    return answer[their];
  }
  const r = rng();
  return r < 0.32 ? 'jab' : r < 0.58 ? 'heavy' : r < 0.78 ? 'dodge' : 'guard';
}
