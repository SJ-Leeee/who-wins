import { describe, expect, it } from 'vitest';
import { CANON_POS } from '../src/face/canonical';
import { alignToCanon, deform, exaggerate, FEATURE_KEYS, measure, neutralFeatures } from '../src/face/features';

describe('features', () => {
  it('기준 얼굴은 모든 특징이 0', () => {
    const m = measure(CANON_POS);
    for (const k of FEATURE_KEYS) expect(Math.abs(m[k])).toBeLessThan(1e-4);
  });
  it('특징값 0 이면 변형하지 않는다', () => {
    const d = deform(neutralFeatures());
    for (let i = 0; i < d.length; i++) expect(d[i]).toBeCloseTo(CANON_POS[i], 5);
  });
  it('한 가지씩 바꾸면 측정이 그 값을 되찾는다', () => {
    const report: Record<string, string> = {};
    for (const k of FEATURE_KEYS) {
      for (const v of [-1, 1]) {
        const f = neutralFeatures();
        f[k] = v;
        const m = measure(alignToCanon(deform(f)));
        report[`${k}${v > 0 ? '+' : '-'}`] = FEATURE_KEYS.filter((j) => Math.abs(m[j]) > 0.15).map((j) => `${j}:${m[j].toFixed(2)}`).join(' ');
        expect(Math.abs(m[k] - v)).toBeLessThan(0.3);
      }
    }
    console.log(report);
  });
  it('여러 특징을 한꺼번에 바꿔도 대체로 되찾는다', () => {
    const f = neutralFeatures();
    FEATURE_KEYS.forEach((k, i) => (f[k] = ((i * 7) % 5) / 2 - 1));
    const m = measure(alignToCanon(deform(f)));
    const err = Math.max(...FEATURE_KEYS.map((k) => Math.abs(m[k] - f[k])));
    console.log('동시 변형 최대 오차', err.toFixed(2));
    expect(err).toBeLessThan(0.5);
  });
  it('과장은 0 을 그대로 두고 나머지를 키운다', () => {
    const f = neutralFeatures();
    f.jaw = 1;
    const e = exaggerate(f, 1);
    expect(e.jaw).toBeCloseTo(2.5);
    expect(e.chin).toBe(0);
  });
});

describe('cleanFace', async () => {
  const { cleanFace } = await import('../src/face/clean');
  const { encodeVerts } = await import('../src/face/fit');
  it('예전 형식(정점)은 특징값으로 바꾼다', () => {
    const f = neutralFeatures();
    f.jaw = 1;
    const old = { verts: encodeVerts(alignToCanon(deform(f))), tex: 'data:image/jpeg;base64,xx', skin: '#c08060', hair: '#111111', hairStyle: 'short' };
    const c = cleanFace(old)!;
    expect(c.shape.jaw).toBeGreaterThan(0.8);
    expect(c).not.toHaveProperty('tex');
  });
  it('범위 밖 값과 잘못된 색은 고친다', () => {
    const c = cleanFace({ shape: { jaw: 99, chin: 'x' }, exag: 7, skin: 'red', beard: 'lol', hairStyle: 'mohawk' })!;
    expect(c.shape.jaw).toBe(2.5);
    expect(c.shape.chin).toBe(0);
    expect(c.exag).toBe(1);
    expect(c.skin).toMatch(/^#[0-9a-f]{6}$/);
    expect(c.beard).toBe('none');
    expect(c.hairStyle).toBe('short');
  });
});
