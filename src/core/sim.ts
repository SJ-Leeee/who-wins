// 싸움 계산: 승패를 정하는 모든 규칙. 순수 함수, 화면과 무관 (브라우저·Node 모두 동작).
// 해커톤판 sim/sim.js 를 옮겨 왔다. 관전 모드는 이 계산을 그대로 재생하고, PvP(core/duel.ts)도 같은 공식을 쓴다.
import type { Character, Stats, StyleId } from '../character/types';
import { MOVES, type MoveId } from './moves';
import { makeRng, type Rng } from './rng';

export interface Strike {
  move: MoveId;
  result: 'hit' | 'block' | 'slip';
  dmg: number;
  ko: boolean;
  /** 주특기로 맞혔다 */
  special: boolean;
  /** 주특기 한 방 KO (큰 연출) */
  specialKO: boolean;
  /** 이 타격에서 발동한 특수능력 id */
  ability?: string | null;
}
export interface Exchange {
  attacker: 0 | 1;
  counter: boolean;
  strikes: Strike[];
}
export interface FightResult {
  winner: 0 | 1;
  exchanges: Exchange[];
}

/** 계산용 선수 값 (캐릭터에서 만든다) */
export interface Fighter {
  name: string;
  style: StyleId;
  special: MoveId;
  height: number;
  weight: number;
  reachCm: number;
  power: number;
  speed: number;
  chin: number;
  defense: number;
  stamina: number;
  ability: { id: string; name: string } | null;
  aggr: number;
  combo: number;
  counter: number;
  moves: Record<MoveId, number>;
}

// aggr = 얼마나 자주 들어가는지, combo = 콤보 길이, counter = 반격 확률, range = 선호 거리(화면용), moves = 기술 비율
export const STYLES: Record<StyleId, { label: string; aggr: number; combo: number; counter: number; range: number; moves: Record<MoveId, number> }> = {
  infighter: { label: '인파이터', aggr: 0.75, combo: 0.7, counter: 0.3, range: -0.25, moves: { jab: 1, cross: 2, hook: 4, upper: 3, body: 3, kick: 0.5, round: 0.3 } },
  outboxer: { label: '아웃복서', aggr: 0.45, combo: 0.3, counter: 0.5, range: 0.45, moves: { jab: 5, cross: 3, hook: 1, upper: 0.5, body: 1, kick: 1, round: 1 } },
  counter: { label: '카운터', aggr: 0.3, combo: 0.4, counter: 0.9, range: 0.2, moves: { jab: 2, cross: 4, hook: 2, upper: 2, body: 1, kick: 0.5, round: 0.5 } },
  kickboxer: { label: '킥복서', aggr: 0.55, combo: 0.5, counter: 0.4, range: 0.35, moves: { jab: 2, cross: 2, hook: 1, upper: 0.5, body: 1, kick: 3, round: 3 } },
};
const STYLE_DEFAULT_MOVE: Record<StyleId, MoveId> = { infighter: 'hook', outboxer: 'jab', counter: 'cross', kickboxer: 'round' };

// 스타일을 지정하지 않은 선수는 가장 높은 스탯으로 정한다 (동점이면 PRIORITY 순)
const STYLE_PRIORITY: (keyof Stats)[] = ['power', 'attackSpeed', 'reach', 'moveSpeed', 'defense', 'toughness', 'stamina'];
const STYLE_BY_STAT: Record<keyof Stats, StyleId> = { power: 'infighter', toughness: 'infighter', attackSpeed: 'infighter', reach: 'outboxer', moveSpeed: 'outboxer', stamina: 'outboxer', defense: 'counter' };
export function styleFromStats(st: Stats): StyleId {
  const top = STYLE_PRIORITY.slice().sort((a, b) => (st[b] || 0) - (st[a] || 0) || STYLE_PRIORITY.indexOf(a) - STYLE_PRIORITY.indexOf(b))[0];
  return STYLE_BY_STAT[top];
}

/** 경기 길이: 공방 수 상한 (약 25초) */
export const MAX_EXCHANGES = 12;

/** 1~10점을 계산용 배율로 (1점 0.75배 ~ 10점 1.35배) */
export function statScale(v: number): number {
  const n = Math.min(10, Math.max(1, Number(v) || 5));
  return 0.75 + ((n - 1) / 9) * 0.6;
}

export function makeFighter(c: Character): Fighter {
  const st = c.stats;
  const style = c.style && STYLES[c.style] ? c.style : styleFromStats(st);
  const special = c.signatureMove && MOVES[c.signatureMove] ? c.signatureMove : STYLE_DEFAULT_MOVE[style];
  const s = STYLES[style];
  const moves = { ...s.moves };
  moves[special] = (moves[special] || 0) + 3;
  const height = Number(c.heightCm) || 175;
  return {
    name: c.name,
    style,
    special,
    height,
    weight: Number(c.weightKg) || 70,
    reachCm: Number(c.reachCm) || height,
    power: statScale(st.power),
    speed: statScale((st.attackSpeed + st.moveSpeed) / 2),
    chin: statScale(st.toughness),
    defense: statScale(st.defense),
    stamina: statScale(st.stamina),
    ability: c.ability ? { id: c.ability.id, name: c.ability.name } : null,
    aggr: s.aggr,
    combo: s.combo,
    counter: s.counter,
    moves,
  };
}

// ---------- 체격 보정: 1~10점 스탯(기술 수준)과 별개로 몸무게·리치 차이를 반영 ----------
/** 몸무게 차이 → 데미지 배율. 무거운 쪽이 더 세게 때리고 덜 아프다 (0.6 ~ 1.6) */
export function bodyDamageFactor(att: Fighter, def: Fighter): number {
  return Math.min(1.6, Math.max(0.6, Math.sqrt(att.weight / def.weight)));
}
/** 리치 차이 → 명중률 보정. 10cm 길면 +1.5%p */
export function bodyHitBonus(att: Fighter, def: Fighter): number {
  return ((att.reachCm - def.reachCm) / 100) * 0.15;
}

export function weightedMove(moves: Partial<Record<MoveId, number>>, rng: Rng): MoveId {
  let total = 0;
  for (const k in moves) total += moves[k as MoveId]!;
  let r = rng() * total;
  for (const k in moves) {
    r -= moves[k as MoveId]!;
    if (r <= 0) return k as MoveId;
  }
  return 'jab';
}

/** 주특기가 맞았을 때 한 방에 끝낼 확률. 상대 체력이 절반 아래일 때만, 낮을수록 올라감 */
export function specialKoChance(att: Fighter, def: Fighter, defHp: number): number {
  if (defHp > 50) return 0;
  let base = (0.06 * att.power) / def.chin;
  if (att.special === 'jab') base *= 0.5;
  return Math.min(0.9, base * (1 + 3 * (1 - defHp / 100)));
}

/** 맞았을 때 기본 피해 (특수능력 적용 전) */
export function baseDamage(move: MoveId, att: Fighter, def: Fighter, rng: Rng): number {
  const spread = 0.8 + rng() * 0.45;
  return Math.round(((MOVES[move].dmg * att.power) / def.chin) * bodyDamageFactor(att, def) * spread * 1.15);
}

/** 한 판 계산 */
export function simulateFight(A: Fighter, B: Fighter, rng: Rng = Math.random): FightResult {
  const P = [A, B];
  const hp = [100, 100];
  const exchanges: Exchange[] = [];
  let forced: 0 | 1 | null = null;
  for (let n = 0; n < MAX_EXCHANGES; n++) {
    let atk: 0 | 1;
    let counter = false;
    if (forced !== null) {
      atk = forced;
      counter = true;
      forced = null;
    } else {
      atk = rng() < A.aggr / (A.aggr + B.aggr) ? 0 : 1;
    }
    const other = (1 - atk) as 0 | 1;
    const att = P[atk];
    const def = P[other];
    const abl = att.ability?.id ?? null;
    const defAbl = def.ability?.id ?? null;
    // 돌파 공격: 거리를 좁히며 시작하는 공격이 가끔 강해짐
    const breakthrough = abl === 'breakthrough' && !counter && rng() < 0.35;
    let len = 1;
    if (rng() < att.combo) len++;
    if (rng() < 0.3) len++;
    const strikes: Strike[] = [];
    for (let i = 0; i < len; i++) {
      const move = i === 0 && len > 1 && rng() < 0.6 ? 'jab' : weightedMove(att.moves, rng);
      // 후반에는 체력(stamina)이 낮은 쪽이 덜 맞힌다
      const tired = Math.max(0, n - 5) * 0.02 * (1.35 - att.stamina);
      let hitChance = 0.5 + (att.speed - def.speed) * 0.4 - tired + bodyHitBonus(att, def);
      if (counter && abl === 'block_counter') hitChance += 0.2;
      if (abl === 'pace_control' && hp[atk] <= 30) hitChance += 0.1;
      const blockChance = 0.3 + (def.defense - 1) * 0.3;
      const r = rng();
      let result: Strike['result'] = 'slip';
      if (r < hitChance) result = 'hit';
      else if (r < hitChance + blockChance) result = 'block';
      let dmg = 0;
      let ability: string | null = null;
      if (result === 'hit') dmg = baseDamage(move, att, def, rng);
      if (result === 'block') dmg = 1;
      if (abl === 'windup' && result === 'hit') {
        dmg = Math.round(dmg * 1.35);
        ability = 'windup';
      }
      if (abl === 'guard_break' && result === 'block') {
        dmg = 4;
        ability = 'guard_break';
      }
      if (breakthrough && i === 0 && result === 'hit') {
        dmg = Math.round(dmg * 1.2);
        ability = 'breakthrough';
      }
      if (counter && i === 0 && abl === 'block_counter') ability = 'block_counter';
      if (abl === 'keep_out' && result === 'hit') ability = 'keep_out';
      if (abl === 'pace_control' && hp[atk] <= 30 && result === 'hit') ability = 'pace_control';
      const special = result === 'hit' && move === att.special;
      let specialKO = false;
      if (special && rng() < specialKoChance(att, def, hp[other])) {
        specialKO = true;
        dmg = Math.max(dmg, hp[other]);
      }
      hp[other] -= dmg;
      const ko = hp[other] <= 0;
      strikes.push({ move, result, dmg, ko, special, specialKO, ability });
      if (ko) {
        exchanges.push({ attacker: atk, counter, strikes });
        return { exchanges, winner: atk };
      }
      if (result === 'slip') {
        if (rng() < def.counter) forced = other;
        break;
      }
      // 블로킹 후 반격: 막자마자 바로 반격
      if (result === 'block' && defAbl === 'block_counter' && rng() < 0.7) {
        forced = other;
        break;
      }
    }
    exchanges.push({ attacker: atk, counter, strikes });
  }
  // 시간 안에 안 끝나면 체력이 많은 쪽이 주특기로 마무리
  const atk: 0 | 1 = hp[0] >= hp[1] ? 0 : 1;
  exchanges.push({ attacker: atk, counter: false, strikes: [{ move: P[atk].special, result: 'hit', dmg: 100, ko: true, special: true, specialKO: true }] });
  return { exchanges, winner: atk };
}

/** n판 승수. seed가 같으면 같은 결과 */
export function simulateMany(A: Fighter, B: Fighter, count = 100, seed = 1): { wins: [number, number] } {
  const rng = makeRng(seed);
  const wins: [number, number] = [0, 0];
  for (let i = 0; i < count; i++) wins[simulateFight(A, B, rng).winner]++;
  return { wins };
}

export interface MatchResult {
  wins: [number, number];
  favorite: 0 | 1 | null;
  fight: FightResult;
}

/**
 * 판결용: n판 승률 + 화면에 재생할 대표 한 판.
 * 대표 판은 승률이 높은 쪽이 이긴 판 (승률 차 10% 미만이면 접전으로 보고 아무 판).
 */
export function simulateMatch(A: Fighter, B: Fighter, count = 100, seed = Math.floor(Math.random() * 2 ** 31)): MatchResult {
  const { wins } = simulateMany(A, B, count, seed);
  const favorite = Math.abs(wins[0] - wins[1]) / count < 0.1 ? null : wins[0] > wins[1] ? 0 : 1;
  const rng = makeRng(seed + 1);
  let fight = simulateFight(A, B, rng);
  for (let i = 0; favorite !== null && fight.winner !== favorite && i < 200; i++) fight = simulateFight(A, B, rng);
  return { wins, favorite, fight };
}
