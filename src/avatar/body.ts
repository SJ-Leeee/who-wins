// 몸 만들기: 뼈대 위에 둥근 덩어리(캡슐)들을 얹고 하나로 녹여 붙여 이음매 없는 몸을 만든다.
// 덩어리의 굵기가 곧 체형이라 몸 폭(girth)에 따라 선수마다 다른 몸이 나온다. 트렁크·글러브·신발도 같은 메시의 일부다.
// 순서: 덩어리 정의 → 거리장(SDF)을 격자에 채움 → 표면 추출(surface nets) → 정점마다 뼈 가중치·부위 계산.
import * as THREE from 'three';
import type { Rig } from './rig';

/** 부위: 정점 색을 정한다 */
export const REGION = { skin: 0, shorts: 1, glove: 2, shoe: 3, band: 4 } as const;

interface Prim {
  a: THREE.Vector3;
  b: THREE.Vector3;
  ra: number;
  rb: number;
  /** 앞뒤 두께 비율 (1 = 둥근 단면, 작을수록 납작) */
  squash: number;
  /** 이 덩어리를 움직이는 뼈 */
  bone: string;
  /** 시작 쪽 관절에서 섞일 뼈 (부모) */
  parent?: string;
  /** 끝 쪽 관절에서 섞일 뼈 (자식) */
  child?: string;
  region: number;
  /** 왼쪽(1)·오른쪽(-1) 팔다리. 정점이 반대편 팔다리 뼈를 따라가지 않게 한다 (0 = 몸통) */
  side: number;
  /** 이웃 덩어리와 녹아 붙는 폭 (cm). 옷은 작게 해서 경계가 또렷하게 남는다 */
  k: number;
}

const CELL = 1.5;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function primitives(rig: Rig, girth: number): Prim[] {
  const B = rig.bindPos;
  const g = girth;
  // 살이 붙을수록 배가 앞으로 나온다
  const belly = 0.74 + Math.max(0, g - 1) * 0.9;
  const out: Prim[] = [];
  const add = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, bone: string, o: Partial<Prim> = {}) =>
    out.push({ a, b, ra, rb, squash: 1, bone, region: REGION.skin, k: 3, side: 0, ...o });
  const mid = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);

  // ---------- 몸통 ----------
  const hips = B.Hips, spine = B.Spine, spine1 = B.Spine1, spine2 = B.Spine2, neck = B.Neck, head = B.Head;
  const chestTop = V(0, neck.y - 4.5, neck.z + 0.6);
  add(hips, spine, 12.2 * g, 11.5 * g, 'Hips', { squash: belly, child: 'Spine' });
  add(spine, spine1, 11.5 * g, 12.7 * g, 'Spine', { squash: belly, parent: 'Hips', child: 'Spine1' });
  add(spine1, spine2, 12.7 * g, 14.0 * g, 'Spine1', { squash: 0.74, parent: 'Spine', child: 'Spine2' });
  add(spine2, chestTop, 14.0 * g, 11.5 * g, 'Spine2', { squash: 0.72, parent: 'Spine1' });
  // 어깨선을 잡는 가로 덩어리와 가슴 근육
  add(V(-11.5, spine2.y + 6.5, spine2.z - 1.2), V(11.5, spine2.y + 6.5, spine2.z - 1.2), 9.2 * g, 9.2 * g, 'Spine2', { squash: 0.88 });
  for (const s of [-1, 1]) add(V(s * 6.6, spine2.y + 3.2, spine2.z + 6.2), V(s * 7.4, spine2.y + 3.2, spine2.z + 6.2), 6.6 * g, 6.4 * g, 'Spine2', { squash: 0.62, k: 2.2 });
  add(V(0, neck.y - 1.5, neck.z), V(0, head.y + 3.5, head.z + 0.6), 5.7, 5.3, 'Neck', { parent: 'Spine2', child: 'Head' });

  // 트렁크: 허리 밴드 + 골반 + 엉덩이
  add(V(0, hips.y + 1.2, hips.z), V(0, hips.y + 3.4, hips.z), 13.0 * g, 12.9 * g, 'Hips', { squash: belly + 0.02, region: REGION.band, k: 0.8 });
  // 골반은 가랑이(엉덩이 관절보다 약 7cm 아래)까지만 내려온다. 그 아래로 내려가면 두 허벅지가 한 덩어리로 붙는다
  add(V(-5.6, hips.y - 3, hips.z - 0.6), V(5.6, hips.y - 3, hips.z - 0.6), Math.min(10.9 * g, 11.2), Math.min(10.9 * g, 11.2), 'Hips', { squash: 0.86, region: REGION.shorts, k: 1.4 });
  add(V(0, hips.y - 3, hips.z), V(0, hips.y - 0.5, hips.z), Math.min(11.6 * g, 12.4), 13.0 * g, 'Hips', { squash: belly, region: REGION.shorts, k: 1.4 });

  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const arm = B[side + 'Arm'], fore = B[side + 'ForeArm'], hand = B[side + 'Hand'];
    const upLeg = B[side + 'UpLeg'], leg = B[side + 'Leg'], foot = B[side + 'Foot'], toe = B[side + 'ToeBase'];
    const out1 = V(s, 0, 0);
    // 이 블록에서 만드는 덩어리 중 'Hips'·'Spine2' 에 붙는 것 말고는 모두 이쪽 팔다리
    const start = out.length;

    // ---------- 팔 ----------
    add(V(s * 3, neck.y - 1.2, neck.z - 0.6), V(s * 13.2, arm.y + 2.2, arm.z + 0.4), 6.4 * g, 5.6 * g, side + 'Shoulder', { parent: 'Spine2' });
    add(arm.clone().addScaledVector(out1, 0.5), arm.clone().addScaledVector(out1, 5), 7.0 * g, 6.3 * g, side + 'Arm', { parent: side + 'Shoulder' });
    add(arm, fore, 6.7 * g, 5.1 * g, side + 'Arm', { parent: side + 'Shoulder', child: side + 'ForeArm' });
    add(fore, hand, 5.4 * g, 3.8 * g, side + 'ForeArm', { parent: side + 'Arm', child: side + 'Hand' });
    // 글러브: 손목 띠 + 주먹
    // 손목 띠는 흰색으로 글러브와 팔을 또렷하게 가른다
    add(hand.clone().addScaledVector(out1, -4.5), hand.clone().addScaledVector(out1, 1), 4.9, 5.4, side + 'Hand', { parent: side + 'ForeArm', region: REGION.band, k: 0.8 });
    add(hand.clone().addScaledVector(out1, 3.5), hand.clone().addScaledVector(out1, 9.5), 7.2, 7.7, side + 'Hand', { region: REGION.glove, k: 1.6 });
    add(hand.clone().add(V(s * 4.5, -1, 5)), hand.clone().add(V(s * 7.5, -1, 5.5)), 3.4, 3.2, side + 'Hand', { region: REGION.glove, k: 1.6 });

    // ---------- 다리 ----------
    // 허벅지: 두 다리 사이에 늘 빈틈이 남도록 굵기에 상한을 두고, 살집은 앞뒤 두께로 표현한다
    const thighTop = upLeg.clone().add(V(s * 0.9, -1, 0));
    const thighR = Math.min(7.4, 6.6 * g + 0.6);
    const thighSquash = 1 + Math.max(0, g - 1) * 1.1;
    add(thighTop, leg, thighR, 6.0 * g, side + 'UpLeg', { parent: 'Hips', child: side + 'Leg', squash: thighSquash, k: 2 });
    add(leg, foot, 6.1 * g, 3.9 * g, side + 'Leg', { parent: side + 'UpLeg', child: side + 'Foot' });
    add(mid(leg, foot, 0.26).add(V(0, 0, -1.6)), mid(leg, foot, 0.36).add(V(0, 0, -1.6)), 6.2 * g, 5.8 * g, side + 'Leg', { k: 2.5 });
    // 트렁크 가랑이
    // 트렁크 다리: 허벅지보다 1cm 두껍게. 양쪽이 닿지 않는다 (중심 사이 18cm, 반지름 합 ≤ 16.8)
    add(thighTop.clone().add(V(0, 1.5, 0)), mid(upLeg, leg, 0.44).add(V(s * 0.6, 0, 0)), thighR + 1.0, Math.min(6.0 * g + 2.4, 8.2), side + 'UpLeg', { parent: 'Hips', region: REGION.shorts, k: 1, squash: thighSquash });
    // 엉덩이
    add(V(s * 6.2, upLeg.y + 0.5, upLeg.z - 5), V(s * 6.6, upLeg.y - 0.5, upLeg.z - 5), Math.min(8.6 * g, 9), Math.min(8.6 * g, 9), 'Hips', { region: REGION.shorts, k: 1.4 });
    // 신발: 발목 + 발등 + 발끝
    add(mid(leg, foot, 0.84), foot, 4.7, 4.9, side + 'Leg', { child: side + 'Foot', region: REGION.shoe, k: 1 });
    add(foot.clone().add(V(0, -3.6, 0.6)), toe.clone().add(V(0, 3.1, -1)), 4.9, 4.2, side + 'Foot', { parent: side + 'Leg', child: side + 'ToeBase', region: REGION.shoe, k: 1.4 });
    add(toe.clone().add(V(0, 3.0, -1)), toe.clone().add(V(0, 2.7, 6)), 4.2, 3.5, side + 'ToeBase', { parent: side + 'Foot', region: REGION.shoe, k: 1.4 });
    for (let i = start; i < out.length; i++) if (out[i].bone !== 'Hips' && out[i].bone !== 'Spine2') out[i].side = s;
  }
  return out;
}

/** 덩어리까지의 거리(대략)와 축 위 위치 t. 축을 벗어난 쪽은 t 가 0 아래·1 위로 나간다 */
function distance(p: Prim, x: number, y: number, z: number): [number, number] {
  const abx = p.b.x - p.a.x, aby = p.b.y - p.a.y, abz = p.b.z - p.a.z;
  const px = x - p.a.x, py = y - p.a.y, pz = z - p.a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const raw = len2 > 1e-9 ? (px * abx + py * aby + pz * abz) / len2 : 0;
  const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  const dx = px - abx * t, dy = py - aby * t, dz = (pz - abz * t) / p.squash;
  return [Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.ra + (p.rb - p.ra) * t), raw];
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export const REGION_COUNT = 5;

export interface BodyMesh {
  geometry: THREE.BufferGeometry;
  /** 정점별 부위 비중 (정점마다 REGION_COUNT 개). 경계에서 색이 계단지지 않게 섞는다 */
  region: Float32Array;
}

const cache = new Map<string, BodyMesh>();

export function buildBody(rig: Rig, girth: number): BodyMesh {
  const key = girth.toFixed(2);
  const hit = cache.get(key);
  if (hit) return hit;
  const prims = primitives(rig, Number(key));

  // ---------- 거리장 ----------
  const min = V(Infinity, Infinity, Infinity), max = V(-Infinity, -Infinity, -Infinity);
  for (const p of prims) {
    const r = Math.max(p.ra, p.rb) + 3;
    min.min(V(Math.min(p.a.x, p.b.x) - r, Math.min(p.a.y, p.b.y) - r, Math.min(p.a.z, p.b.z) - r));
    max.max(V(Math.max(p.a.x, p.b.x) + r, Math.max(p.a.y, p.b.y) + r, Math.max(p.a.z, p.b.z) + r));
  }
  min.y = Math.max(min.y, -CELL * 2);
  const nx = Math.ceil((max.x - min.x) / CELL) + 1, ny = Math.ceil((max.y - min.y) / CELL) + 1, nz = Math.ceil((max.z - min.z) / CELL) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1e3);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (const p of prims) {
    const r = Math.max(p.ra, p.rb) + p.k + CELL * 2;
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v - r - o) / CELL));
    const hi = (v: number, o: number, n: number) => Math.min(n - 1, Math.ceil((v + r - o) / CELL));
    const i0 = lo(Math.min(p.a.x, p.b.x), min.x), i1 = hi(Math.max(p.a.x, p.b.x), min.x, nx);
    const j0 = lo(Math.min(p.a.y, p.b.y), min.y), j1 = hi(Math.max(p.a.y, p.b.y), min.y, ny);
    const k0 = lo(Math.min(p.a.z, p.b.z), min.z), k1 = hi(Math.max(p.a.z, p.b.z), min.z, nz);
    for (let k = k0; k <= k1; k++) {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const n = at(i, j, k);
          field[n] = smin(field[n], distance(p, min.x + i * CELL, min.y + j * CELL, min.z + k * CELL)[0], p.k);
        }
      }
    }
  }
  // 발바닥은 바닥에서 평평하게 자른다
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[at(i, j, k)] = Math.max(field[at(i, j, k)], 0.35 - (min.y + j * CELL));

  // ---------- 표면 추출 (surface nets): 표면이 지나는 칸마다 정점 하나, 부호가 바뀌는 모서리마다 사각형 하나 ----------
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corner = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1];
  const edges = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  const f = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          f[c] = field[at(i + corner[c * 3], j + corner[c * 3 + 1], k + corner[c * 3 + 2])];
          if (f[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let e = 0; e < 24; e += 2) {
          const c0 = edges[e], c1 = edges[e + 1];
          if (f[c0] < 0 === f[c1] < 0) continue;
          const t = f[c0] / (f[c0] - f[c1]);
          sx += corner[c0 * 3] + (corner[c1 * 3] - corner[c0 * 3]) * t;
          sy += corner[c0 * 3 + 1] + (corner[c1 * 3 + 1] - corner[c0 * 3 + 1]) * t;
          sz += corner[c0 * 3 + 2] + (corner[c1 * 3 + 2] - corner[c0 * 3 + 2]) * t;
          n++;
        }
        cellVert[at(i, j, k)] = pos.length / 3;
        pos.push(min.x + (i + sx / n) * CELL, min.y + (j + sy / n) * CELL, min.z + (k + sz / n) * CELL);
      }
    }
  }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = field[at(i, j, k)] < 0;
        if (s !== field[at(i + 1, j, k)] < 0) quad(cellVert[at(i, j - 1, k - 1)], cellVert[at(i, j, k - 1)], cellVert[at(i, j, k)], cellVert[at(i, j - 1, k)], !s);
        if (s !== field[at(i, j + 1, k)] < 0) quad(cellVert[at(i - 1, j, k - 1)], cellVert[at(i - 1, j, k)], cellVert[at(i, j, k)], cellVert[at(i, j, k - 1)], !s);
        if (s !== field[at(i, j, k + 1)] < 0) quad(cellVert[at(i - 1, j - 1, k)], cellVert[at(i, j - 1, k)], cellVert[at(i, j, k)], cellVert[at(i - 1, j, k)], !s);
      }
    }
  }

  // ---------- 정점마다: 어느 덩어리에 속하는지 → 뼈 가중치, 부위 ----------
  const count = pos.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const region = new Float32Array(count * REGION_COUNT);
  const boneId = rig.boneIndex;
  const dist = new Float32Array(prims.length);
  const along = new Float32Array(prims.length);
  const acc = new Map<number, number>();
  const JOINT = 0.24;
  const step = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let v = 0; v < count; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let best = 0;
    for (let n = 0; n < prims.length; n++) {
      [dist[n], along[n]] = distance(prims[n], x, y, z);
      if (dist[n] < dist[best]) best = n;
    }
    acc.clear();
    for (let n = 0; n < prims.length; n++) {
      // 표면에서 가까운 덩어리일수록 크게. 멀리 있는 덩어리(반대쪽 다리 등)는 거의 0
      const share = Math.exp(-(dist[n] - dist[best]) / 1.3);
      if (share < 0.02) continue;
      const p = prims[n];
      if (p.side && prims[best].side && p.side !== prims[best].side) continue;
      // 툰 화풍: 부위 경계를 또렷하게 (계단만 없앨 만큼만 섞는다)
      region[v * REGION_COUNT + p.region] += Math.exp(-(dist[n] - dist[best]) / 0.07);
      // 관절 근처에서는 이웃 뼈와 반반 섞어 부드럽게 접히게 한다
      const toChild = p.child ? 0.5 * step(1 - JOINT, 1 + JOINT, along[n]) : 0;
      const toParent = p.parent ? 0.5 * (1 - step(-JOINT, JOINT, along[n])) : 0;
      const put = (name: string, w: number) => w > 0 && acc.set(boneId[name], (acc.get(boneId[name]) || 0) + w * share);
      put(p.bone, 1 - toChild - toParent);
      if (p.child) put(p.child, toChild);
      if (p.parent) put(p.parent, toParent);
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0);
    top.forEach(([id, w], n) => {
      skinIndex[v * 4 + n] = id;
      skinWeight[v * 4 + n] = w / sum;
    });
  }

  // 부위 비중을 정규화하고 이웃끼리 두 번 평균 내 경계를 매끈하게
  const neighbors: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < index.length; i += 3) {
    for (let e = 0; e < 3; e++) neighbors[index[i + e]].push(index[i + ((e + 1) % 3)]);
  }
  for (let v = 0; v < count; v++) {
    let sum = 0;
    for (let r = 0; r < REGION_COUNT; r++) sum += region[v * REGION_COUNT + r];
    for (let r = 0; r < REGION_COUNT; r++) region[v * REGION_COUNT + r] /= sum || 1;
  }
  for (let pass = 0; pass < 1; pass++) {
    const prev = region.slice();
    for (let v = 0; v < count; v++) {
      const nb = neighbors[v];
      for (let r = 0; r < REGION_COUNT; r++) {
        let acc2 = prev[v * REGION_COUNT + r] * 2;
        for (const u of nb) acc2 += prev[u * REGION_COUNT + r];
        region[v * REGION_COUNT + r] = acc2 / (2 + nb.length);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // 감는 방향이 뒤집혔으면(법선이 안쪽) 통째로 뒤집는다: 정수리 쪽 정점의 법선이 아래를 보면 뒤집힌 것
  let topV = 0;
  for (let v = 1; v < count; v++) if (pos[v * 3 + 1] > pos[topV * 3 + 1]) topV = v;
  if ((geometry.attributes.normal as THREE.BufferAttribute).getY(topV) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geometry.setIndex(index);
    geometry.computeVertexNormals();
  }
  // 법선 다듬기: 표면 추출로 생긴 잔떨림이 툰 셰이딩 단계에서 얼룩으로 보이지 않게, 이웃 법선과 세 번 평균 낸다
  const nrm = geometry.attributes.normal as THREE.BufferAttribute;
  for (let pass = 0; pass < 3; pass++) {
    const prev = (nrm.array as Float32Array).slice();
    for (let v = 0; v < count; v++) {
      let x = prev[v * 3] * 2, y = prev[v * 3 + 1] * 2, z = prev[v * 3 + 2] * 2;
      for (const u of neighbors[v]) {
        x += prev[u * 3];
        y += prev[u * 3 + 1];
        z += prev[u * 3 + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      nrm.setXYZ(v, x / l, y / l, z / l);
    }
  }
  nrm.needsUpdate = true;
  const built = { geometry, region };
  cache.set(key, built);
  return built;
}
