// 머리카락: 두상을 감싸는 껍질 + (긴 머리면) 아래로 늘어지는 커튼.
// 정수리에서 헤어라인까지를 구면 격자로 나누고, 헤어라인 모양(이마·관자놀이·구레나룻·뒷목)은 방향별로 정한다.
// 결이 보이는 텍스처를 그리고, 끝부분은 투명하게 잘라 헤어라인이 삐죽삐죽한 머리털로 끝나게 한다.
import * as THREE from 'three';
import { toonGradient } from '../avatar/toon';
import type { HairStyle } from '../character/types';

const NA = 64;
const NB = 20;
const NC = 10;

/** 헤어라인까지의 각도 (정수리에서 잰 극각). a = 방위각, 0 이 얼굴 정면 */
function hairline(style: HairStyle, a: number): number {
  const s = Math.abs(a);
  // 정면(이마) → 관자놀이에서 살짝 들어감 → 귀 위 구레나룻 → 뒷목
  const keys: [number, number][] =
    style === 'buzz'
      ? [[0, 0.88], [0.45, 0.95], [0.9, 1.18], [1.25, 1.55], [1.45, 1.45], [1.8, 1.9], [2.4, 2.25], [Math.PI, 2.35]]
      : style === 'long'
      ? [[0, 0.95], [0.45, 1.0], [0.9, 1.3], [1.35, 1.6], [2.0, 2.2], [Math.PI, 2.35]]
      : // 이마는 드러나고, 귀 뒤에서 뒷목까지 비스듬히 내려간다
        [[0, 0.84], [0.45, 0.92], [0.9, 1.18], [1.25, 1.58], [1.45, 1.5], [1.8, 1.95], [2.4, 2.3], [Math.PI, 2.4]];
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i][0]) {
      const [x0, y0] = keys[i - 1], [x1, y1] = keys[i];
      const t = (s - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t * t * (3 - 2 * t);
    }
  }
  return keys[keys.length - 1][1];
}

/** 긴 머리 커튼 길이 (cm). 얼굴 앞은 0, 옆·뒤로 갈수록 길다 */
function curtain(a: number): number {
  const s = Math.abs(a);
  const t = Math.max(0, Math.min(1, (s - 0.85) / 0.9));
  return 13 * t * t * (3 - 2 * t);
}

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** 매끈한 1차원 잡음 (0~1). 주기 period 로 감긴다 */
function noise1(x: number, period: number, seed: number): number {
  const i = Math.floor(x), f = x - i;
  const a = hash(((i % period) + period) % period + seed * 97), b = hash((((i + 1) % period) + period) % period + seed * 97);
  return a + (b - a) * f * f * (3 - 2 * f);
}

function strandTexture(color: string): THREE.CanvasTexture {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const shade = (dl: number, a = 1) => {
    const k = new THREE.Color().setHSL(hsl.h, hsl.s, Math.max(0.02, Math.min(0.95, hsl.l + dl)));
    return `rgba(${Math.round(k.r * 255)},${Math.round(k.g * 255)},${Math.round(k.b * 255)},${a})`;
  };
  g.fillStyle = shade(0);
  g.fillRect(0, 0, W, H);
  // 결: 세로(정수리 → 끝) 방향으로 밝고 어두운 가닥
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * W;
    const light = Math.random() < 0.5;
    g.strokeStyle = shade(light ? 0.05 + Math.random() * 0.12 : -0.04 - Math.random() * 0.06, 0.35 + Math.random() * 0.4);
    g.lineWidth = 2 + Math.random() * 5;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + (Math.random() - 0.5) * 10, H * 0.35, x + (Math.random() - 0.5) * 14, H * 0.7, x + (Math.random() - 0.5) * 18, H);
    g.stroke();
  }
  // 끝부분: 가닥마다 길이를 달리해 투명하게 잘라낸다 (v=0 쪽이 끝, 캔버스 아래쪽)
  const d = g.getImageData(0, 0, W, H);
  const tips = new Float32Array(W);
  for (let x = 0; x < W; x++) tips[x] = 0.015 + 0.12 * Math.pow(noise1(x / 14, W / 14, 1), 1.5) + 0.05 * noise1(x / 3, W / 3, 2) + 0.025 * hash(x * 3.1);
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H;
    for (let x = 0; x < W; x++) if (v < tips[x]) d.data[(y * W + x) * 4 + 3] = 0;
  }
  g.putImageData(d, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export interface HairInput {
  style: HairStyle;
  color: string;
  center: THREE.Vector3;
  /** 머리 표면 정점 (얼굴 + 두상). 머리카락이 표면 바로 위에 얹히도록 방향별 반지름을 잰다 */
  headPos: Float32Array;
  /** 표면 정점을 못 찾은 방향의 예비 반지름 */
  fallback: (dir: THREE.Vector3) => number;
}

export function buildHair(inp: HairInput): { mesh: THREE.Mesh; dispose(): void } | null {
  if (inp.style === 'bald') return null;
  const { center } = inp;
  const n = inp.headPos.length / 3;
  const dirs = new Float32Array(n * 3);
  const lens = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = inp.headPos[i * 3] - center.x, y = inp.headPos[i * 3 + 1] - center.y, z = inp.headPos[i * 3 + 2] - center.z;
    const l = Math.hypot(x, y, z) || 1;
    dirs[i * 3] = x / l;
    dirs[i * 3 + 1] = y / l;
    dirs[i * 3 + 2] = z / l;
    lens[i] = l;
  }
  const surface = (d: THREE.Vector3) => {
    let best = 0;
    for (let i = 0; i < n; i++) {
      if (dirs[i * 3] * d.x + dirs[i * 3 + 1] * d.y + dirs[i * 3 + 2] * d.z > 0.985 && lens[i] > best) best = lens[i];
    }
    return best > 0 ? best : inp.fallback(d);
  };

  const long = inp.style === 'long';
  const rows = NB + (long ? NC : 0);
  const pos: number[] = [];
  const uv: number[] = [];
  const d = new THREE.Vector3();
  for (let ia = 0; ia <= NA; ia++) {
    const a = -Math.PI + (ia / NA) * Math.PI * 2;
    const edge = hairline(inp.style, a);
    const hang = long ? curtain(a) : 0;
    let last = new THREE.Vector3();
    for (let ib = 0; ib <= rows; ib++) {
      const capRow = Math.min(ib, NB);
      const s = capRow / NB;
      const beta = s * edge;
      d.set(Math.sin(beta) * Math.sin(a), Math.cos(beta), Math.sin(beta) * Math.cos(a));
      // 정수리는 부풀고 헤어라인에서는 두피에 붙는다. 짧은 머리는 정수리에 삐죽한 결을 준다
      const crown = 1 - s;
      const buzz = inp.style === 'buzz';
      const tuft = long || buzz ? 0 : 0.55 * crown * noise1((ia / NA) * 22, 22, 3) * noise1(ib * 0.9, 1000, 5);
      const lift = buzz ? 0.12 + 0.15 * Math.min(1, s * 3) : 0.25 + (long ? 1.25 : 0.95) * Math.sin(Math.min(1, s * 1.6) * Math.PI * 0.5) * (0.55 + 0.45 * crown) + tuft;
      const r = surface(d) + lift * (1 - 0.75 * Math.pow(s, 6));
      const p = new THREE.Vector3().copy(d).multiplyScalar(r).add(center);
      if (ib > NB) {
        // 커튼: 헤어라인에서 아래로 늘어진다. 끝으로 갈수록 바깥으로 살짝 벌어진다
        const e = (ib - NB) / NC;
        const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
        p.copy(last).add(new THREE.Vector3(0, -hang / NC, 0)).addScaledVector(out, (0.25 * hang) / NC * e);
      }
      last = p;
      pos.push(p.x, p.y, p.z);
      // v: 1 = 정수리, 0 = 끝 (끝 쪽이 투명하게 잘려 나간다)
      const total = NB + (long ? NC * (hang / 13) : 0);
      const along = ib <= NB ? ib : NB + (ib - NB) * (hang / 13);
      uv.push((ia / NA) * 6, 1 - along / Math.max(1e-3, total));
    }
  }
  const idx: number[] = [];
  const at = (ia: number, ib: number) => ia * (rows + 1) + ib;
  for (let ia = 0; ia < NA; ia++) {
    for (let ib = 0; ib < rows; ib++) {
      idx.push(at(ia, ib), at(ia + 1, ib), at(ia, ib + 1), at(ia + 1, ib), at(ia + 1, ib + 1), at(ia, ib + 1));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 바깥을 보게: 정수리 정점의 법선이 아래를 보면 뒤집는다
  if ((geo.attributes.normal as THREE.BufferAttribute).getY(at(NA / 2, 1)) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  const tex = strandTexture(inp.color);
  const mat = new THREE.MeshToonMaterial({ map: tex, alphaTest: 0.5, gradientMap: toonGradient(), side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
