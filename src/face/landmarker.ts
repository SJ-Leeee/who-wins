// MediaPipe FaceLandmarker: 사진에서 얼굴 랜드마크 468점(3D)을 뽑는다. 전부 브라우저 안에서 돌고 사진은 밖으로 나가지 않는다.
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { N_VERTS } from './fit';

const BASE = import.meta.env.BASE_URL + 'mediapipe';
let pending: Promise<FaceLandmarker> | null = null;

async function create(delegate: 'GPU' | 'CPU'): Promise<FaceLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(BASE);
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${BASE}/face_landmarker.task`, delegate },
    runningMode: 'IMAGE',
    numFaces: 1,
  });
}

export function getLandmarker(): Promise<FaceLandmarker> {
  pending ??= create('GPU').catch(() => create('CPU'));
  pending.catch(() => {
    pending = null;
  });
  return pending;
}

export interface Detection {
  /** 랜드마크를 찾은 그림 (원본을 줄이거나 여백을 붙였을 수 있다). 텍스처는 여기서 떠 온다 */
  source: HTMLCanvasElement;
  /** 카메라 좌표 (+x 오른쪽, +y 위, +z 카메라 쪽). 단위는 source 의 픽셀 */
  view: Float32Array;
  /** source 안에서의 위치 (0~1, y는 아래로) */
  uv: Float32Array;
}

const MAX_SIDE = 1024;

function toCanvas(img: CanvasImageSource, w: number, h: number, pad: number): HTMLCanvasElement {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const iw = Math.round(w * k), ih = Math.round(h * k);
  const px = Math.round(iw * pad), py = Math.round(ih * pad);
  const c = document.createElement('canvas');
  c.width = iw + px * 2;
  c.height = ih + py * 2;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  if (pad > 0) {
    // 여백은 사진 가장자리를 늘린 색으로 (검은 테두리보다 얼굴 검출이 잘 된다)
    g.drawImage(img, 0, 0, w, h, 0, 0, c.width, c.height);
    g.fillStyle = 'rgba(128,128,128,0.55)';
    g.fillRect(0, 0, c.width, c.height);
  }
  g.drawImage(img, 0, 0, w, h, px, py, iw, ih);
  return c;
}

/**
 * 사진에서 얼굴을 찾는다. 얼굴이 사진을 꽉 채우면 검출기가 놓치기 때문에, 못 찾으면 여백을 붙여 다시 시도한다.
 */
export async function detectFace(img: HTMLImageElement | HTMLCanvasElement | ImageBitmap): Promise<Detection | null> {
  const lm = await getLandmarker();
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  for (const pad of [0, 0.35, 0.8]) {
    const source = toCanvas(img, w, h, pad);
    const found = lm.detect(source).faceLandmarks[0];
    if (!found || found.length < N_VERTS) continue;
    const view = new Float32Array(N_VERTS * 3);
    const uv = new Float32Array(N_VERTS * 2);
    for (let i = 0; i < N_VERTS; i++) {
      const p = found[i];
      uv[i * 2] = p.x;
      uv[i * 2 + 1] = p.y;
      view[i * 3] = p.x * source.width;
      view[i * 3 + 1] = -p.y * source.height;
      view[i * 3 + 2] = -p.z * source.width;
    }
    return { source, view, uv };
  }
  return null;
}
