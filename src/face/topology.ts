// 기준 얼굴 메시의 모양 정보
import { CANON_TRI } from './canonical';

/** 얼굴 윤곽을 이루는 정점을 순서대로 (머리 메시에서 얼굴과 두상을 잇는 데 쓴다) */
export function boundaryLoop(): number[] {
  const next = new Map<number, number>();
  const used = new Set<string>();
  for (let i = 0; i < CANON_TRI.length; i += 3) {
    const t = [CANON_TRI[i], CANON_TRI[i + 1], CANON_TRI[i + 2]];
    for (let k = 0; k < 3; k++) used.add(`${t[k]}_${t[(k + 1) % 3]}`);
  }
  for (const key of used) {
    const [a, b] = key.split('_').map(Number);
    if (!used.has(`${b}_${a}`)) next.set(a, b);
  }
  const start = next.keys().next().value as number;
  const loop = [start];
  for (let v = next.get(start)!; v !== start && loop.length < 200; v = next.get(v)!) loop.push(v);
  return loop;
}
