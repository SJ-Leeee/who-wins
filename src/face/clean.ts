// 밖에서 온 얼굴 데이터(저장소, PvP 상대) 검증. 값의 범위·형식을 강제하고, 예전 형식은 변환한다
import type { Beard, FaceData, HairStyle } from '../character/types';
import { decodeDetail, FEATURE_KEYS, FEATURE_LIMIT, measure, neutralFeatures } from './features';
import { decodeVerts } from './fit';

const COLOR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);
const HAIR: HairStyle[] = ['short', 'buzz', 'long', 'bald'];
const BEARD: Beard[] = ['none', 'stubble', 'full', 'mustache'];

export function cleanFace(f: any): FaceData | null {
  if (!f || typeof f !== 'object') return null;
  let shape = neutralFeatures();
  if (f.shape && typeof f.shape === 'object') {
    for (const k of FEATURE_KEYS) shape[k] = num(f.shape[k], -FEATURE_LIMIT, FEATURE_LIMIT, 0);
  } else if (typeof f.verts === 'string') {
    // 예전 형식: 사진에서 만든 정점 → 특징값
    const v = decodeVerts(f.verts);
    if (v) shape = measure(v);
  } else return null;
  return {
    shape,
    ...(typeof f.detail === 'string' && f.detail.length < 2000 && decodeDetail(f.detail) ? { detail: f.detail } : {}),
    exag: num(f.exag, 0, 1, 0.5),
    brow: num(f.brow, 0, 1, 0.5),
    mouth: num(f.mouth, 0, 1, 0),
    beard: BEARD.includes(f.beard) ? f.beard : 'none',
    skin: COLOR.test(f.skin) ? f.skin : '#e3ae87',
    hair: COLOR.test(f.hair) ? f.hair : '#2c1e17',
    hairStyle: HAIR.includes(f.hairStyle) ? f.hairStyle : 'short',
  };
}
