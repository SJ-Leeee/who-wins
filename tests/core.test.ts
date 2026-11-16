import { describe, expect, it } from 'vitest';
import { PRESETS } from '../src/character/presets';
import { STAT_BUDGET } from '../src/character/types';
import { botAction, DUEL_ACTIONS, DUEL_MAX_ROUNDS, initialDuel, resolveRound, type DuelAction } from '../src/core/duel';
import { makeRng } from '../src/core/rng';
import { makeFighter, simulateFight, simulateMany, simulateMatch } from '../src/core/sim';
import { alignView, caricature, decodeVerts, encodeVerts, fuseViews, N_VERTS } from '../src/face/fit';
import { CANON_POS } from '../src/face/canonical';

const F = PRESETS.map(makeFighter);

describe('sim', () => {
  it('프리셋 스탯 합은 모두 같다', () => {
    for (const c of PRESETS) expect(Object.values(c.stats).reduce((a, b) => a + b, 0)).toBe(STAT_BUDGET);
  });
  it('같은 시드면 같은 경기', () => {
    expect(simulateFight(F[0], F[1], makeRng(7))).toEqual(simulateFight(F[0], F[1], makeRng(7)));
  });
  it('마지막 타격은 KO 이고 승자가 쳤다', () => {
    for (let s = 0; s < 50; s++) {
      const r = simulateFight(F[s % 6], F[(s + 1) % 6], makeRng(s));
      const last = r.exchanges[r.exchanges.length - 1];
      expect(last.attacker).toBe(r.winner);
      expect(last.strikes[last.strikes.length - 1].ko).toBe(true);
    }
  });
  it('100판 승수 합은 100, 대표 판은 우세한 쪽 승리', () => {
    const m = simulateMatch(F[1], F[2], 100, 3);
    expect(m.wins[0] + m.wins[1]).toBe(100);
    if (m.favorite !== null) expect(m.fight.winner).toBe(m.favorite);
    expect(simulateMany(F[1], F[2], 100, 3).wins).toEqual(m.wins);
  });
});

function playDuel(a: number, b: number, seed: number, pick: (s: ReturnType<typeof initialDuel>, who: 0 | 1, rng: () => number) => DuelAction) {
  const rng = makeRng(seed);
  let st = initialDuel();
  const log: unknown[] = [];
  while (!st.over) {
    const acts: [DuelAction, DuelAction] = [pick(st, 0, rng), pick(st, 1, rng)];
    const r = resolveRound(st, [F[a], F[b]], acts, makeRng(seed * 1000 + st.round));
    log.push(r.exchanges);
    st = r.state;
  }
  return { st, log };
}

describe('duel', () => {
  it('같은 입력이면 두 기기에서 같은 결과', () => {
    expect(playDuel(0, 1, 5, botAction)).toEqual(playDuel(0, 1, 5, botAction));
  });
  it('항상 12라운드 안에 끝나고 체력·기력이 범위 안', () => {
    for (let s = 1; s < 200; s++) {
      const { st } = playDuel(s % 6, (s * 5 + 1) % 6, s, botAction);
      expect(st.round).toBeLessThanOrEqual(DUEL_MAX_ROUNDS);
      for (const v of [...st.hp, ...st.sp]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
      if (st.over!.method === 'KO') expect(st.hp[1 - st.over!.winner]).toBe(0);
    }
  });
  it('투지가 모자란 주특기는 강타로 처리', () => {
    const r = resolveRound(initialDuel(), [F[0], F[1]], ['special', 'guard'], makeRng(1));
    expect(r.state.focus[0]).toBe(0);
    expect(r.exchanges[0].strikes[0].result).toBe('block');
  });
  it('한 가지만 누르는 전략은 봇에게 유리하지 않다', () => {
    const rates: Record<string, number> = {};
    for (const only of DUEL_ACTIONS.filter((a) => a !== 'special')) {
      let wins = 0, n = 0;
      for (let s = 1; s <= 300; s++) {
        // 같은 선수끼리: 전략 차이만 본다
        const who = s % 6;
        const { st } = playDuel(who, who, s, (state, me, rng) => (me === 0 ? only : botAction(state, me, rng)));
        wins += st.over!.winner === 0 ? 1 : 0;
        n++;
      }
      rates[only] = wins / n;
    }
    console.log('한 가지 전략 승률', rates);
    for (const k in rates) expect(rates[k]).toBeLessThan(0.6);
  });
});

describe('face fit', () => {
  // 기준 얼굴을 돌리고 키우고 옮긴 뒤 다시 맞추면 원래대로 돌아와야 한다
  const transformed = (yawDeg: number, scale: number) => {
    const a = (yawDeg * Math.PI) / 180;
    const out = new Float32Array(N_VERTS * 3);
    for (let i = 0; i < N_VERTS; i++) {
      const x = CANON_POS[i * 3], y = CANON_POS[i * 3 + 1], z = CANON_POS[i * 3 + 2];
      out[i * 3] = scale * (Math.cos(a) * x + Math.sin(a) * z) + 300;
      out[i * 3 + 1] = scale * y - 200;
      out[i * 3 + 2] = scale * (-Math.sin(a) * x + Math.cos(a) * z);
    }
    return out;
  };
  it('회전·크기·위치를 되돌린다', () => {
    const fit = alignView(transformed(30, 12));
    let err = 0;
    for (let i = 0; i < fit.pos.length; i++) err = Math.max(err, Math.abs(fit.pos[i] - CANON_POS[i]));
    expect(err).toBeLessThan(0.01);
    expect(Math.abs(Math.abs(fit.yaw) - 30)).toBeLessThan(0.5);
  });
  it('옆 사진이 깊이 오차를 바로잡는다', () => {
    // 정면 사진: 깊이가 절반으로 눌린 얼굴 (깊이 추정이 틀린 경우). 옆 사진: 정확
    const flat = new Float32Array(CANON_POS);
    for (let i = 2; i < flat.length; i += 3) flat[i] *= 0.5;
    const front = { pos: flat, dir: [0, 0, 1] as [number, number, number], yaw: 0, pitch: 0 };
    const sideL = { ...alignView(transformed(80, 10)) };
    const sideR = { ...alignView(transformed(-80, 10)) };
    const fused = fuseViews([front, sideL, sideR]);
    const nose = 1 * 3 + 2;
    expect(Math.abs(fused[nose] - CANON_POS[nose])).toBeLessThan(Math.abs(flat[nose] - CANON_POS[nose]) * 0.35);
  });
  it('과장 0 은 그대로, 저장 형식은 왕복된다', () => {
    const c = caricature(CANON_POS, 0);
    expect(Array.from(c)).toEqual(Array.from(CANON_POS));
    const back = decodeVerts(encodeVerts(CANON_POS))!;
    let err = 0;
    for (let i = 0; i < back.length; i++) err = Math.max(err, Math.abs(back[i] - CANON_POS[i]));
    expect(err).toBeLessThan(0.001);
  });
});
