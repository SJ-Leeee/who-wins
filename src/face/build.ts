// 사진 → 얼굴 특징. 사진은 특징을 재는 데만 쓰고 저장하지 않는다.
// 여러 각도 사진이 있으면 합쳐서 코 높이·턱 깊이를 더 정확히 잰다.
import type { Beard, FaceData, HairStyle } from '../character/types';
import { FEATURE_KEYS, FEATURE_LIMIT, measure, type Features } from './features';
import { alignView, fuseViews, type ViewFit } from './fit';
import { detectFace, type Detection } from './landmarker';
import { HAIR_COLORS, nearest, SKIN_TONES } from './palette';

/**
 * 사진 랜드마크는 기준 얼굴 모델과 원래 조금 다르게 잡힌다 (코 폭·눈꼬리 등이 누구든 한쪽으로 치우침).
 * 사진 6장에서 잰 평균을 "평균 얼굴"로 빼고, 흩어진 정도로 나눠 특징값 ±1 이 "눈에 띄게 다름"이 되게 맞춘다.
 * 표본이 적어 대략적인 값이다. 사진이 더 모이면 다시 잰다.
 */
const PHOTO_MEAN: Features = {faceWidth: -0.77, faceLength: 0.29, jaw: 0.33, chin: -0.29, forehead: -0.62, eyeSize: 0.83, eyeGap: -0.12, eyeTilt: 0.47, browHeight: -0.57, noseLength: -0.45, noseWidth: 1.78, mouthWidth: 1.16, lips: 0.49};
const PHOTO_SD: Features = {faceWidth: 1.15, faceLength: 1.58, jaw: 0.5, chin: 0.5, forehead: 0.5, eyeSize: 0.5, eyeGap: 0.5, eyeTilt: 0.5, browHeight: 0.69, noseLength: 0.5, noseWidth: 0.5, mouthWidth: 0.92, lips: 0.58};

function calibrate(raw: Features): Features {
  return Object.fromEntries(FEATURE_KEYS.map((k) => [k, Math.max(-FEATURE_LIMIT, Math.min(FEATURE_LIMIT, Math.round(((raw[k] - PHOTO_MEAN[k]) / PHOTO_SD[k]) * 100) / 100))])) as Features;
}

export type ImageLike = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** 사진 분석 결과 (사진 자체는 들어 있지 않다) */
export interface FaceScan {
  shape: Features;
  skin: string;
  hair: string;
  beard: Beard;
  /** 쓰인 사진별 각도. 첫 번째가 정면으로 삼은 사진 */
  views: { yaw: number; pitch: number; input: number }[];
  /** 얼굴을 못 찾은 사진 번호 */
  failed: number[];
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('사진을 불러오지 못했습니다'));
    img.src = src;
  });
}

// ---------- 색 뽑기 ----------
const SKIN_POINTS = [50, 280, 205, 425, 101, 330, 151, 108, 337, 123, 352, 36, 266];
/** 수염이 나는 자리: 턱끝, 턱 양옆, 인중 */
const BEARD_POINTS = [199, 175, 152, 148, 377, 176, 400, 164, 167, 393];

type RGB = [number, number, number];
const lum = (c: number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

function patch(det: Detection, i: number, r = 3): RGB | null {
  const g = det.source.getContext('2d', { willReadFrequently: true })!;
  const x0 = Math.round(det.uv[i * 2] * det.source.width) - r, y0 = Math.round(det.uv[i * 2 + 1] * det.source.height) - r;
  if (x0 < 0 || y0 < 0 || x0 + r * 2 + 1 > det.source.width || y0 + r * 2 + 1 > det.source.height) return null;
  const d = g.getImageData(x0, y0, r * 2 + 1, r * 2 + 1).data;
  const c: RGB = [0, 0, 0];
  for (let k = 0; k < d.length; k += 4) for (let ch = 0; ch < 3; ch++) c[ch] += d[k + ch] / (d.length / 4);
  return c;
}

/** 여러 점의 색에서 너무 밝거나(번들거림) 어두운(그림자) 쪽을 빼고 평균 */
function trimmedMean(samples: RGB[]): RGB | null {
  if (!samples.length) return null;
  samples.sort((a, b) => lum(a) - lum(b));
  const cut = samples.length >= 6 ? Math.floor(samples.length / 4) : 0;
  const mid = samples.slice(cut, samples.length - cut);
  const out: RGB = [0, 0, 0];
  for (const c of mid) for (let k = 0; k < 3; k++) out[k] += c[k] / mid.length;
  return out;
}

/** 이마 위쪽 색 = 머리카락 색. 사진에 머리가 잘렸으면 null */
function hairSample(det: Detection): RGB | null {
  const g = det.source.getContext('2d', { willReadFrequently: true })!;
  const W = det.source.width, H = det.source.height;
  const top = [det.uv[10 * 2] * W, det.uv[10 * 2 + 1] * H];
  const chin = [det.uv[152 * 2] * W, det.uv[152 * 2 + 1] * H];
  const up = [top[0] - chin[0], top[1] - chin[1]];
  const found: RGB[] = [];
  for (const k of [0.1, 0.16, 0.22]) {
    for (const side of [-0.12, 0, 0.12]) {
      const x = Math.round(top[0] + up[0] * k - up[1] * side), y = Math.round(top[1] + up[1] * k + up[0] * side);
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
      const d = g.getImageData(x - 2, y - 2, 5, 5).data;
      const c: RGB = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) c[ch] += d[i + ch] / 25;
      found.push(c);
    }
  }
  if (found.length < 3) return null;
  found.sort((a, b) => lum(a) - lum(b));
  // 어두운 쪽 절반 (배경이 섞여 밝아지는 것을 줄인다)
  return trimmedMean(found.slice(0, Math.ceil(found.length / 2)));
}

/** 수염 자리가 볼보다 얼마나 어두운가 → 수염 종류 */
function beardOf(det: Detection, skin: RGB): Beard {
  const b = trimmedMean(BEARD_POINTS.map((i) => patch(det, i, 2)).filter((c): c is RGB => !!c));
  if (!b) return 'none';
  const ratio = lum(b) / Math.max(1, lum(skin));
  return ratio < 0.62 ? 'full' : ratio < 0.8 ? 'stubble' : 'none';
}

/** 사진들을 분석한다. 얼굴을 하나도 못 찾으면 null */
export async function scanFaces(images: ImageLike[]): Promise<FaceScan | null> {
  const found: { fit: ViewFit; det: Detection; input: number }[] = [];
  const failed: number[] = [];
  for (let i = 0; i < images.length; i++) {
    const det = await detectFace(images[i]);
    if (!det) {
      failed.push(i);
      continue;
    }
    found.push({ fit: alignView(det.view), det, input: i });
  }
  if (!found.length) return null;
  // 가장 정면에 가까운 사진을 기준으로 삼는다 (색을 뽑는 사진)
  found.sort((a, b) => Math.hypot(a.fit.yaw, a.fit.pitch) - Math.hypot(b.fit.yaw, b.fit.pitch));
  const front = found[0].det;
  const skinRgb = trimmedMean(SKIN_POINTS.map((i) => patch(front, i)).filter((c): c is RGB => !!c)) ?? [220, 175, 140];
  const hairRgb = hairSample(front);
  return {
    shape: calibrate(measure(fuseViews(found.map((v) => v.fit)))),
    skin: nearest(skinRgb, SKIN_TONES),
    hair: hairRgb ? nearest(hairRgb, HAIR_COLORS) : HAIR_COLORS[1],
    beard: beardOf(front, skinRgb),
    views: found.map((v) => ({ yaw: v.fit.yaw, pitch: v.fit.pitch, input: v.input })),
    failed,
  };
}

export function faceFromScan(scan: FaceScan, opt: { exag?: number; brow?: number; hairStyle?: HairStyle } = {}): FaceData {
  return { shape: scan.shape, exag: opt.exag ?? 0.5, brow: opt.brow ?? 0.5, beard: scan.beard, skin: scan.skin, hair: scan.hair, hairStyle: opt.hairStyle ?? 'short' };
}
