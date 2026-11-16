// 사진 여러 장 → 얼굴 데이터(FaceData). 캐릭터 만들기 화면과 프리셋 얼굴 준비가 같이 쓴다.
import type { FaceData, HairStyle } from '../character/types';
import { bakeAtlas, type AtlasView } from './atlas';
import { alignView, caricature, encodeVerts, fuseViews, vertexNormals, visibility, type ViewFit } from './fit';
import { detectFace } from './landmarker';

export type ImageLike = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** 사진 분석 결과. 과장 정도·머리 모양을 바꿀 때는 다시 분석하지 않고 이것으로 얼굴만 다시 조립한다 */
export interface FaceScan {
  /** 합친 얼굴 정점 (과장 전) */
  fused: Float32Array;
  tex: string;
  skin: string;
  hair: string | null;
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

/** 사진들을 분석한다. 얼굴을 하나도 못 찾으면 null */
export async function scanFaces(images: ImageLike[]): Promise<FaceScan | null> {
  const found: { fit: ViewFit; source: HTMLCanvasElement; uv: Float32Array; input: number }[] = [];
  const failed: number[] = [];
  for (let i = 0; i < images.length; i++) {
    const det = await detectFace(images[i]);
    if (!det) {
      failed.push(i);
      continue;
    }
    found.push({ fit: alignView(det.view), source: det.source, uv: det.uv, input: i });
  }
  if (!found.length) return null;
  // 가장 정면에 가까운 사진을 기준으로 삼는다 (피부색, 텍스처의 바탕)
  found.sort((a, b) => Math.hypot(a.fit.yaw, a.fit.pitch) - Math.hypot(b.fit.yaw, b.fit.pitch));
  const fused = fuseViews(found.map((v) => v.fit));
  const normals = vertexNormals(fused);
  const atlasViews: AtlasView[] = found.map((v, k) => {
    const vis = visibility(normals, v.fit.dir);
    const weight = new Float32Array(vis.length);
    // 세제곱: 그 부위를 가장 정면으로 본 사진이 거의 다 차지하게 (여러 사진이 반반 섞이면 흐려진다)
    for (let i = 0; i < vis.length; i++) weight[i] = vis[i] ** 3 + (k === 0 ? 0.02 : 0);
    return { source: v.source, uv: v.uv, weight };
  });
  const baked = bakeAtlas(atlasViews);
  return {
    fused,
    tex: baked.canvas.toDataURL('image/jpeg', 0.9),
    skin: baked.skin,
    hair: baked.hair,
    views: found.map((v) => ({ yaw: v.fit.yaw, pitch: v.fit.pitch, input: v.input })),
    failed,
  };
}

export interface FaceOptions {
  /** 캐리커처 과장 0~1 */
  exaggeration: number;
  hairStyle: HairStyle;
  hairColor?: string;
}

export const DEFAULT_FACE_OPTIONS: FaceOptions = { exaggeration: 0.45, hairStyle: 'short' };

export function composeFace(scan: FaceScan, opt: FaceOptions = DEFAULT_FACE_OPTIONS): FaceData {
  return {
    verts: encodeVerts(caricature(scan.fused, opt.exaggeration)),
    tex: scan.tex,
    skin: scan.skin,
    hair: opt.hairColor || scan.hair || '#1c1613',
    hairStyle: opt.hairStyle,
    views: scan.views.length,
  };
}

/** 사진 주소 한 장으로 바로 얼굴 만들기 (프리셋 선수) */
export async function faceFromPhoto(url: string, opt: FaceOptions = DEFAULT_FACE_OPTIONS): Promise<FaceData | null> {
  const scan = await scanFaces([await loadImage(url)]);
  return scan ? composeFace(scan, opt) : null;
}
