// 얼굴 특징: 사진 대신 이 수치만 저장하고 전송한다.
// - 측정: 사진에서 뽑은 랜드마크(기준 얼굴 좌표계로 정렬한 468점)를 재서 특징값으로 바꾼다
// - 변형: 기준 얼굴을 특징값만큼 늘리고 줄여 그 사람 얼굴형을 만든다. 과장(exag)만큼 키워서 캐리커처가 된다
// 특징값 0 = 평균 얼굴. ±1 이 대략 "눈에 띄게 다름". 측정은 변형의 역함수가 되도록 맞춰 둔다 (measure(deform(p)) ≈ p).
import { CANON_POS, CANON_TRI } from './canonical';
import { N_VERTS, similarity } from './fit';

export const FEATURE_KEYS = ['faceWidth', 'faceLength', 'jaw', 'chin', 'forehead', 'eyeSize', 'eyeGap', 'eyeTilt', 'browHeight', 'noseLength', 'noseWidth', 'mouthWidth', 'lips'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type Features = Record<FeatureKey, number>;

export const FEATURE_LABEL: Record<FeatureKey, [string, string, string]> = {
  // [이름, 음수 쪽, 양수 쪽]
  faceWidth: ['얼굴 폭', '갸름', '넓음'],
  faceLength: ['얼굴 길이', '짧음', '긺'],
  jaw: ['턱선', '좁음', '각짐'],
  chin: ['턱끝', '짧음', '긺'],
  forehead: ['이마', '좁음', '넓음'],
  eyeSize: ['눈 크기', '작음', '큼'],
  eyeGap: ['눈 사이', '좁음', '넓음'],
  eyeTilt: ['눈꼬리', '처짐', '올라감'],
  browHeight: ['눈썹 높이', '낮음', '높음'],
  noseLength: ['코 길이', '짧음', '긺'],
  noseWidth: ['코 폭', '좁음', '넓음'],
  mouthWidth: ['입 폭', '좁음', '넓음'],
  lips: ['입술 두께', '얇음', '두꺼움'],
};

/** 특징값 한계. 과장을 곱한 뒤에도 이 안으로 자른다 */
export const FEATURE_LIMIT = 2.5;

export const neutralFeatures = (): Features => Object.fromEntries(FEATURE_KEYS.map((k) => [k, 0])) as Features;

/** 과장 0~1 → 특징값 배율 (1 ~ 2.6) */
export const exaggerate = (f: Features, exag: number): Features =>
  Object.fromEntries(FEATURE_KEYS.map((k) => [k, Math.max(-FEATURE_LIMIT, Math.min(FEATURE_LIMIT, (f[k] || 0) * (1 + 1.6 * exag)))])) as Features;

// ---------- 얼굴의 주요 지점 (MediaPipe 랜드마크 번호) ----------
export const LM = {
  top: 10, chin: 152, cheekR: 234, cheekL: 454, jawR: 172, jawL: 397,
  eyeROut: 33, eyeRIn: 133, eyeRTop: 159, eyeRBot: 145, eyeLIn: 362, eyeLOut: 263, eyeLTop: 386, eyeLBot: 374,
  browR: 105, browL: 334, between: 9, bridge: 168, tip: 1, sub: 2, alarR: 129, alarL: 358,
  mouthR: 61, mouthL: 291, lipTop: 0, lipBot: 17,
};
export const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
export const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
export const BROW_R = { upper: [70, 63, 105, 66, 107], lower: [46, 53, 52, 65, 55] };
export const BROW_L = { upper: [300, 293, 334, 296, 336], lower: [276, 283, 282, 295, 285] };
export const LIPS_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
export const LIPS_SEAM = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const JAW_LINE = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454];

type Vec = [number, number, number];
const get = (p: Float32Array, i: number): Vec => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
const dist = (p: Float32Array, a: number, b: number) => {
  const A = get(p, a), B = get(p, b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
};
const center = (p: Float32Array, ids: number[]): Vec => {
  const c: Vec = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) c[k] += p[i * 3 + k] / ids.length;
  return c;
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- 측정: 얼굴 크기에 대한 비율 (사진마다 다른 크기·거리에 영향받지 않게) ----------
const BASE_W = Math.hypot(CANON_POS[LM.cheekR * 3] - CANON_POS[LM.cheekL * 3], CANON_POS[LM.cheekR * 3 + 1] - CANON_POS[LM.cheekL * 3 + 1], CANON_POS[LM.cheekR * 3 + 2] - CANON_POS[LM.cheekL * 3 + 2]);
const BASE_L = Math.hypot(CANON_POS[LM.top * 3] - CANON_POS[LM.chin * 3], CANON_POS[LM.top * 3 + 1] - CANON_POS[LM.chin * 3 + 1], CANON_POS[LM.top * 3 + 2] - CANON_POS[LM.chin * 3 + 2]);
function ratios(p: Float32Array): Features {
  const width = dist(p, LM.cheekR, LM.cheekL);
  const length = dist(p, LM.top, LM.chin);
  // 사진은 기준 얼굴 크기에 맞춰 정렬된 뒤라 폭·길이를 그대로 잰다
  const size = Math.sqrt(BASE_W * BASE_L);
  const eyeW = (dist(p, LM.eyeROut, LM.eyeRIn) + dist(p, LM.eyeLOut, LM.eyeLIn)) / 2;
  const eyeH = (dist(p, LM.eyeRTop, LM.eyeRBot) + dist(p, LM.eyeLTop, LM.eyeLBot)) / 2;
  // 눈꼬리: 바깥 눈꼬리가 안쪽보다 얼마나 높은가 (눈 폭 대비)
  const tilt = ((p[LM.eyeROut * 3 + 1] - p[LM.eyeRIn * 3 + 1]) + (p[LM.eyeLOut * 3 + 1] - p[LM.eyeLIn * 3 + 1])) / 2 / eyeW;
  const browY = (p[LM.browR * 3 + 1] + p[LM.browL * 3 + 1]) / 2;
  const eyeY = (p[LM.eyeRTop * 3 + 1] + p[LM.eyeLTop * 3 + 1]) / 2;
  return {
    faceWidth: width,
    faceLength: length,
    jaw: dist(p, LM.jawR, LM.jawL) / width,
    chin: dist(p, LM.lipBot, LM.chin) / length,
    forehead: (p[LM.top * 3 + 1] - browY) / length,
    eyeSize: Math.sqrt(eyeW * eyeH) / size,
    eyeGap: dist(p, LM.eyeRIn, LM.eyeLIn) / width,
    // 기울기는 0 근처라 비율 대신 차이로 잰다 (+1 해서 다른 값들과 같은 방식으로 다룬다)
    eyeTilt: 1 + tilt,
    browHeight: (browY - eyeY) / length,
    noseLength: dist(p, LM.bridge, LM.sub) / length,
    noseWidth: dist(p, LM.alarR, LM.alarL) / width,
    mouthWidth: dist(p, LM.mouthR, LM.mouthL) / width,
    lips: dist(p, LM.lipTop, LM.lipBot) / length,
  };
}

// ---------- 변형: 기준 얼굴 → 특징값만큼 바꾼 얼굴 ----------
/** 영역 하나를 중심 c 기준으로 늘리거나 옮긴다. w = 그 정점이 영역에 속하는 정도 */
function regionWeight(x: number, y: number, c: Vec, rx: number, ry: number): number {
  return Math.exp(-(((x - c[0]) / rx) ** 2) - ((y - c[1]) / ry) ** 2);
}

const EYE_R_C = center(CANON_POS, EYE_R);
const EYE_L_C = center(CANON_POS, EYE_L);
const BROW_R_C = center(CANON_POS, [...BROW_R.upper, ...BROW_R.lower]);
const BROW_L_C = center(CANON_POS, [...BROW_L.upper, ...BROW_L.lower]);
const MOUTH_C = center(CANON_POS, LIPS_OUTER);
const BRIDGE_Y = CANON_POS[LM.bridge * 3 + 1];

export function deform(f: Features): Float32Array {
  const out = new Float32Array(CANON_POS);
  const F = (k: FeatureKey) => Math.max(-FEATURE_LIMIT, Math.min(FEATURE_LIMIT, f[k] || 0));
  for (let i = 0; i < N_VERTS; i++) {
    const x0 = CANON_POS[i * 3], y0 = CANON_POS[i * 3 + 1], z0 = CANON_POS[i * 3 + 2];
    let x = x0, y = y0, z = z0;
    // 이목구비 (기준 얼굴 좌표로 영역을 정해서, 얼굴형 변형과 서로 섞이지 않게 먼저 한다)
    for (const [c, s] of [[EYE_R_C, -1], [EYE_L_C, 1]] as const) {
      const w = regionWeight(x0, y0, c, 2.3, 1.6);
      if (w < 1e-3) continue;
      const k = 1 + 0.32 * F('eyeSize') * w;
      x = c[0] + (x - c[0]) * k;
      y = c[1] + (y - c[1]) * k;
      x += s * 0.55 * F('eyeGap') * w;
      // 눈꼬리: 안쪽 끝을 축으로 돌린다 (바깥이 올라가면 +)
      const ang = s * 0.14 * F('eyeTilt') * w;
      const dx = x - c[0], dy = y - c[1];
      x = c[0] + dx * Math.cos(ang) - dy * Math.sin(ang);
      y = c[1] + dx * Math.sin(ang) + dy * Math.cos(ang);
    }
    for (const c of [BROW_R_C, BROW_L_C]) {
      const w = regionWeight(x0, y0, c, 3.2, 1.3);
      y += 0.55 * F('browHeight') * w;
    }
    {
      const w = Math.exp(-((x0 / 2.4) ** 2)) * smooth(BRIDGE_Y + 1.5, BRIDGE_Y - 0.5, y0) * smooth(-3.6, -2.0, y0) * smooth(2.5, 4.5, z0);
      if (w > 1e-3) {
        y = BRIDGE_Y + (y - BRIDGE_Y) * (1 + 0.2 * F('noseLength') * w);
        z += 0.25 * F('noseLength') * w * smooth(5, 7.5, z0);
        x *= 1 + 0.28 * F('noseWidth') * w;
      }
    }
    {
      const w = regionWeight(x0, y0, MOUTH_C, 3.6, 1.5);
      if (w > 1e-3) {
        x = MOUTH_C[0] + (x - MOUTH_C[0]) * (1 + 0.22 * F('mouthWidth') * w);
        y = MOUTH_C[1] + (y - MOUTH_C[1]) * (1 + 0.38 * F('lips') * w);
      }
    }
    // 얼굴형
    const below = smooth(0, -8, y0);
    x *= 1 + 0.16 * F('jaw') * below;
    const chinW = smooth(-4.5, -9.4, y0) * Math.exp(-((x0 / 4.5) ** 2));
    y -= 1.4 * F('chin') * chinW;
    y += 1.4 * F('forehead') * smooth(4.5, 8.3, y0);
    x *= 1 + 0.09 * F('faceWidth');
    y *= 1 + 0.08 * F('faceLength');
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

/** 점들을 기준 얼굴에 정렬 (사진 랜드마크가 거치는 것과 같은 단계) */
export function alignToCanon(p: Float32Array): Float32Array {
  const { s, R, t } = similarity(p, CANON_POS, N_VERTS);
  const out = new Float32Array(p.length);
  for (let i = 0; i < N_VERTS; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    for (let r = 0; r < 3; r++) out[i * 3 + r] = s * (R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z) + t[r];
  }
  return out;
}

const BASE = ratios(CANON_POS);
const rel = (r: Features) => FEATURE_KEYS.map((k) => r[k] / BASE[k] - 1);

// 특징 하나를 바꾸면 여러 측정값이 같이 변한다 (턱끝을 늘리면 얼굴 길이도 길어진다).
// 특징값 → 측정값 변화의 행렬 J 를 수치 미분으로 구해 두고, 측정할 때 J 의 역행렬로 풀어 서로 섞이지 않게 한다
const J_INV = (() => {
  const n = FEATURE_KEYS.length;
  const J = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  FEATURE_KEYS.forEach((k, col) => {
    const f = neutralFeatures();
    f[k] = 0.5;
    const d = rel(ratios(alignToCanon(deform(f))));
    for (let row = 0; row < n; row++) J[row][col] = d[row] / 0.5;
  });
  // 가우스-조르당 역행렬
  const A = J.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c];
    for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const m = A[r][c];
      for (let j = 0; j < 2 * n; j++) A[r][j] -= m * A[c][j];
    }
  }
  return A.map((row) => row.slice(n));
})();

/** 정렬된 랜드마크 → 특징값 (과장 전). 사진의 랜드마크 오차를 생각해 한계 안으로 자른다.
 * 변형이 완전한 선형이 아니라서, 추정 → 그 값으로 변형해 다시 재기 → 차이만큼 고치기를 몇 번 반복한다 */
export function measure(p: Float32Array): Features {
  const target = rel(ratios(p));
  const f = neutralFeatures();
  const clampF = (v: number) => Math.max(-FEATURE_LIMIT * 1.2, Math.min(FEATURE_LIMIT * 1.2, v));
  for (let iter = 0; iter < 6; iter++) {
    const cur = iter === 0 ? target.map(() => 0) : rel(ratios(alignToCanon(deform(f))));
    const diff = target.map((t, j) => t - cur[j]);
    let moved = 0;
    FEATURE_KEYS.forEach((k, i) => {
      let v = 0;
      for (let j = 0; j < diff.length; j++) v += J_INV[i][j] * diff[j];
      f[k] = clampF(f[k] + v);
      moved = Math.max(moved, Math.abs(v));
    });
    if (moved < 1e-3) break;
  }
  for (const k of FEATURE_KEYS) f[k] = Math.max(-FEATURE_LIMIT, Math.min(FEATURE_LIMIT, f[k]));
  return f;
}

// ---------- 세부 윤곽: 13개 특징으로 설명되지 않는 나머지 차이 ----------
// 눈매·턱선 곡선·눈썹 모양처럼 그 사람만의 윤곽. 점마다 생기는 측정 잡음은 이웃끼리 평균 내 다듬는다.
// 1바이트(0.03cm 단위)로 줄여 base64 로 저장한다 (468 × 3 = 1404바이트).

const DETAIL_STEP = 0.03;
let neighborCache: number[][] | null = null;
function neighbors(): number[][] {
  if (neighborCache) return neighborCache;
  const sets = Array.from({ length: N_VERTS }, () => new Set<number>());
  for (let i = 0; i < CANON_TRI.length; i += 3) {
    const t = [CANON_TRI[i], CANON_TRI[i + 1], CANON_TRI[i + 2]];
    for (let k = 0; k < 3; k++) {
      sets[t[k]].add(t[(k + 1) % 3]);
      sets[t[k]].add(t[(k + 2) % 3]);
    }
  }
  neighborCache = sets.map((s) => [...s]);
  return neighborCache;
}

/** 이웃 점과 평균 내기를 n 번 (높은 주파수 잡음 제거) */
export function smoothField(d: Float32Array, n: number): Float32Array {
  const nb = neighbors();
  let cur = d;
  for (let it = 0; it < n; it++) {
    const next = new Float32Array(cur.length);
    for (let i = 0; i < N_VERTS; i++) {
      for (let k = 0; k < 3; k++) {
        let s = cur[i * 3 + k] * 2;
        for (const j of nb[i]) s += cur[j * 3 + k];
        next[i * 3 + k] = s / (2 + nb[i].length);
      }
    }
    cur = next;
  }
  return cur;
}

/** 정렬된 얼굴 − (특징값으로 변형한 얼굴) = 세부 윤곽 */
export function residual(p: Float32Array, f: Features): Float32Array {
  const base = alignToCanon(deform(f));
  const d = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) d[i] = p[i] - base[i];
  return smoothField(d, 3);
}

export function encodeDetail(d: Float32Array): string {
  const q = new Int8Array(d.length);
  for (let i = 0; i < d.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(d[i] / DETAIL_STEP)));
  let s = '';
  for (const b of new Uint8Array(q.buffer)) s += String.fromCharCode(b);
  return btoa(s);
}

export function decodeDetail(text: string | undefined | null): Float32Array | null {
  if (!text) return null;
  try {
    const s = atob(text);
    if (s.length !== N_VERTS * 3) return null;
    const q = new Int8Array(s.length);
    for (let i = 0; i < s.length; i++) q[i] = (s.charCodeAt(i) << 24) >> 24;
    return Float32Array.from(q, (v) => v * DETAIL_STEP);
  } catch {
    return null;
  }
}

/** 화면에 그릴 얼굴: 특징값 변형 + 세부 윤곽. 둘 다 과장만큼 키운다 (세부 윤곽은 원래 작아서 더 크게) */
export function caricatureVerts(f: Features, detail: Float32Array | null, exag: number): Float32Array {
  const v = deform(exaggerate(f, exag));
  if (!detail) return v;
  const k = 1 + 5 * exag;
  for (let i = 0; i < v.length; i++) v[i] += detail[i] * k * (i % 3 === 2 ? 0.5 : 1);
  return v;
}
