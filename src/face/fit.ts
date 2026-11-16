// 얼굴 랜드마크 → 기준 얼굴(canonical)에 정렬, 여러 각도 합치기, 캐리커처 과장.
// 순수 계산이라 Node 에서도 돈다 (tests/fit.test.ts).
import { CANON_POS, CANON_TRI } from './canonical';

export const N_VERTS = 468;

export interface ViewFit {
  /** 기준 얼굴 좌표계로 옮긴 정점 (cm) */
  pos: Float32Array;
  /** 이 사진의 카메라가 있는 방향 (기준 얼굴 좌표계 단위 벡터). 정면이면 (0,0,1) */
  dir: [number, number, number];
  /** 좌우 각도(도). + 는 카메라가 얼굴의 왼쪽(+x)에 있음 */
  yaw: number;
  /** 상하 각도(도). + 는 카메라가 위 */
  pitch: number;
}

/**
 * Horn 방법: s·R·a + t 가 b 에 가장 가깝게 되는 닮음 변환.
 * R 은 행 우선 3×3.
 */
export function similarity(a: Float32Array, b: Float32Array, n: number): { s: number; R: number[]; t: number[] } {
  const ca = [0, 0, 0];
  const cb = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      ca[k] += a[i * 3 + k];
      cb[k] += b[i * 3 + k];
    }
  }
  for (let k = 0; k < 3; k++) {
    ca[k] /= n;
    cb[k] /= n;
  }
  // S[j][k] = Σ a_j · b_k
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let aa = 0;
  for (let i = 0; i < n; i++) {
    const ax = a[i * 3] - ca[0], ay = a[i * 3 + 1] - ca[1], az = a[i * 3 + 2] - ca[2];
    const bx = b[i * 3] - cb[0], by = b[i * 3 + 1] - cb[1], bz = b[i * 3 + 2] - cb[2];
    S[0] += ax * bx; S[1] += ax * by; S[2] += ax * bz;
    S[3] += ay * bx; S[4] += ay * by; S[5] += ay * bz;
    S[6] += az * bx; S[7] += az * by; S[8] += az * bz;
    aa += ax * ax + ay * ay + az * az;
  }
  const [Sxx, Sxy, Sxz, Syx, Syy, Syz, Szx, Szy, Szz] = S;
  const Nm = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  // 가장 큰 고윳값의 고유벡터 = 회전 쿼터니언. 양의 정부호가 되게 밀어 놓고 거듭제곱법
  let shift = 0;
  for (const row of Nm) for (const v of row) shift += Math.abs(v);
  let q = [1, 0, 0, 0];
  for (let it = 0; it < 300; it++) {
    const r = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      r[i] = shift * q[i];
      for (let j = 0; j < 4; j++) r[i] += Nm[i][j] * q[j];
    }
    const len = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
    q = r.map((v) => v / len);
  }
  const [w, x, y, z] = q;
  const R = [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
  let num = 0;
  for (let i = 0; i < n; i++) {
    const ax = a[i * 3] - ca[0], ay = a[i * 3 + 1] - ca[1], az = a[i * 3 + 2] - ca[2];
    const bx = b[i * 3] - cb[0], by = b[i * 3 + 1] - cb[1], bz = b[i * 3 + 2] - cb[2];
    num += bx * (R[0] * ax + R[1] * ay + R[2] * az) + by * (R[3] * ax + R[4] * ay + R[5] * az) + bz * (R[6] * ax + R[7] * ay + R[8] * az);
  }
  const s = aa > 0 ? num / aa : 1;
  const t = [
    cb[0] - s * (R[0] * ca[0] + R[1] * ca[1] + R[2] * ca[2]),
    cb[1] - s * (R[3] * ca[0] + R[4] * ca[1] + R[5] * ca[2]),
    cb[2] - s * (R[6] * ca[0] + R[7] * ca[1] + R[8] * ca[2]),
  ];
  return { s, R, t };
}

/**
 * 사진 한 장의 랜드마크(카메라 좌표: +x 오른쪽, +y 위, +z 카메라 쪽)를 기준 얼굴에 맞춘다.
 * 사진마다 고개 각도·크기·위치가 달라도 같은 좌표계로 모인다.
 */
export function alignView(view: Float32Array): ViewFit {
  const { s, R, t } = similarity(view, CANON_POS, N_VERTS);
  const pos = new Float32Array(N_VERTS * 3);
  for (let i = 0; i < N_VERTS; i++) {
    const x = view[i * 3], y = view[i * 3 + 1], z = view[i * 3 + 2];
    pos[i * 3] = s * (R[0] * x + R[1] * y + R[2] * z) + t[0];
    pos[i * 3 + 1] = s * (R[3] * x + R[4] * y + R[5] * z) + t[1];
    pos[i * 3 + 2] = s * (R[6] * x + R[7] * y + R[8] * z) + t[2];
  }
  const dir: [number, number, number] = [R[2], R[5], R[8]];
  const yaw = (Math.atan2(dir[0], dir[2]) * 180) / Math.PI;
  const pitch = (Math.asin(Math.max(-1, Math.min(1, dir[1]))) * 180) / Math.PI;
  return { pos, dir, yaw, pitch };
}

/** 정점 법선 (삼각형 면적 가중) */
export function vertexNormals(pos: Float32Array): Float32Array {
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i < CANON_TRI.length; i += 3) {
    const a = CANON_TRI[i] * 3, b = CANON_TRI[i + 1] * 3, c = CANON_TRI[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k] += nx;
      nrm[k + 1] += ny;
      nrm[k + 2] += nz;
    }
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l;
    nrm[i + 1] /= l;
    nrm[i + 2] /= l;
  }
  return nrm;
}

const CANON_NORMALS = vertexNormals(CANON_POS);

/** 정점이 이 사진에서 얼마나 정면으로 보이는가 (0~1). 텍스처 섞기와 합치기 가중치에 쓴다 */
export function visibility(normals: Float32Array, dir: [number, number, number]): Float32Array {
  const w = new Float32Array(N_VERTS);
  for (let i = 0; i < N_VERTS; i++) {
    w[i] = Math.max(0, normals[i * 3] * dir[0] + normals[i * 3 + 1] * dir[1] + normals[i * 3 + 2] * dir[2]);
  }
  return w;
}

/**
 * 여러 각도의 결과를 하나로 합친다.
 * 사진에서 화면 평면 방향(가로·세로) 위치는 정확하고 깊이 방향은 추정이라 부정확하다.
 * 그래서 사진마다 "카메라 방향 성분"은 조금만 믿고(DEPTH_TRUST) 나머지는 그대로 믿는 가중 최소제곱으로 푼다.
 * 옆얼굴 사진이 있으면 코 높이·턱 깊이가 옆 사진의 정확한 값으로 채워진다.
 */
const DEPTH_TRUST = 0.15;
export function fuseViews(views: ViewFit[]): Float32Array {
  if (views.length === 1) return views[0].pos.slice();
  const out = new Float32Array(N_VERTS * 3);
  const vis = views.map((v) => visibility(CANON_NORMALS, v.dir));
  for (let i = 0; i < N_VERTS; i++) {
    // A·p = b, A = Σ w(I − (1−ε)ddᵀ)
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const b = [0, 0, 0];
    for (let k = 0; k < views.length; k++) {
      const d = views[k].dir;
      // 옆얼굴 사진에서 코끝은 법선이 카메라를 등지지만 윤곽으로 또렷이 보인다. 그래서 안 보이는 쪽도 가중치를 꽤 남긴다
      const w = 0.25 + 0.75 * vis[k][i];
      const p = [views[k].pos[i * 3], views[k].pos[i * 3 + 1], views[k].pos[i * 3 + 2]];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const m = w * ((r === c ? 1 : 0) - (1 - DEPTH_TRUST) * d[r] * d[c]);
          A[r * 3 + c] += m;
          b[r] += m * p[c];
        }
      }
    }
    const p = solve3(A, b);
    out[i * 3] = p[0];
    out[i * 3 + 1] = p[1];
    out[i * 3 + 2] = p[2];
  }
  return out;
}

function solve3(A: number[], b: number[]): number[] {
  const [a, b2, c, d, e, f, g, h, i] = A;
  const det = a * (e * i - f * h) - b2 * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) return b;
  const inv = [
    (e * i - f * h) / det, (c * h - b2 * i) / det, (b2 * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b2 * g - a * h) / det, (a * e - b2 * d) / det,
  ];
  return [
    inv[0] * b[0] + inv[1] * b[1] + inv[2] * b[2],
    inv[3] * b[0] + inv[4] * b[1] + inv[5] * b[2],
    inv[6] * b[0] + inv[7] * b[1] + inv[8] * b[2],
  ];
}

/**
 * 캐리커처: 평균 얼굴(기준 얼굴)과 다른 정도를 키운다. amount 0 = 그대로, 1 = 가장 과장.
 * 긴 턱은 더 길게, 넓은 광대는 더 넓게. 깊이 방향은 추정 오차가 커서 덜 과장한다.
 */
export function caricature(pos: Float32Array, amount: number): Float32Array {
  const kxy = 1 + 0.9 * amount;
  const kz = 1 + 0.35 * amount;
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    out[i] = CANON_POS[i] + (pos[i] - CANON_POS[i]) * kxy;
    out[i + 1] = CANON_POS[i + 1] + (pos[i + 1] - CANON_POS[i + 1]) * kxy;
    out[i + 2] = CANON_POS[i + 2] + (pos[i + 2] - CANON_POS[i + 2]) * kz;
  }
  return out;
}

// ---------- 저장용 인코딩 (cm × 1000 → Int16 → base64) ----------
export function encodeVerts(pos: Float32Array): string {
  const q = new Int16Array(pos.length);
  for (let i = 0; i < pos.length; i++) q[i] = Math.max(-32767, Math.min(32767, Math.round(pos[i] * 1000)));
  const bytes = new Uint8Array(q.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function decodeVerts(text: string): Float32Array | null {
  try {
    const s = atob(text);
    if (s.length !== N_VERTS * 6) return null;
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    const q = new Int16Array(bytes.buffer);
    const out = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) out[i] = q[i] / 1000;
    return out;
  } catch {
    return null;
  }
}
