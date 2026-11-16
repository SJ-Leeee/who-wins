// 여러 각도 사진 → 펼친 얼굴 텍스처 한 장.
// 각 사진을 얼굴 지도(UV) 위에 그리고, 그 부위가 정면으로 잘 보이는 사진일수록 크게 섞는다.
// 그다음 피부를 매끈하게 다듬고 색을 살짝 올려 캐릭터 느낌으로 만든다. 가장자리는 피부색으로 녹여 머리와 이어지게 한다.
import * as THREE from 'three';
import { CANON_TRI, CANON_UV } from './canonical';
import { N_VERTS } from './fit';

export const ATLAS_SIZE = 512;

export interface AtlasView {
  source: HTMLCanvasElement;
  /** source 안에서의 정점 위치 (0~1, y는 아래로) */
  uv: Float32Array;
  /** 정점별 섞는 비중 (0~1) */
  weight: Float32Array;
}

// ---------- 색 뽑기 ----------
const SKIN_POINTS = [50, 280, 205, 425, 101, 330, 151, 108, 337, 123, 352, 36, 266];

function samplePatch(g: CanvasRenderingContext2D, x: number, y: number, r = 3): [number, number, number] | null {
  const w = g.canvas.width, h = g.canvas.height;
  const x0 = Math.round(x) - r, y0 = Math.round(y) - r;
  if (x0 < 0 || y0 < 0 || x0 + r * 2 + 1 > w || y0 + r * 2 + 1 > h) return null;
  const d = g.getImageData(x0, y0, r * 2 + 1, r * 2 + 1).data;
  let R = 0, G = 0, B = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    R += d[i];
    G += d[i + 1];
    B += d[i + 2];
  }
  return [R / n, G / n, B / n];
}

const lum = (c: number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** 볼·이마 여러 곳의 평균색. 너무 밝거나(번들거림) 어두운(그림자) 점은 뺀다 */
function skinColor(view: AtlasView, weightMin = 0): [number, number, number] {
  const g = view.source.getContext('2d', { willReadFrequently: true })!;
  const samples: [number, number, number][] = [];
  for (const i of SKIN_POINTS) {
    if (view.weight[i] < weightMin) continue;
    const c = samplePatch(g, view.uv[i * 2] * view.source.width, view.uv[i * 2 + 1] * view.source.height);
    if (c) samples.push(c);
  }
  if (!samples.length) return [200, 160, 135];
  samples.sort((a, b) => lum(a) - lum(b));
  const cut = samples.length >= 6 ? Math.floor(samples.length / 4) : 0;
  const mid = samples.slice(cut, samples.length - cut);
  const out: [number, number, number] = [0, 0, 0];
  for (const c of mid) for (let k = 0; k < 3; k++) out[k] += c[k] / mid.length;
  return out;
}

/** 이마 위쪽 색 = 머리카락 색. 사진에 머리가 잘렸으면 null */
function hairColor(view: AtlasView): [number, number, number] | null {
  const g = view.source.getContext('2d', { willReadFrequently: true })!;
  const W = view.source.width, H = view.source.height;
  const top = [view.uv[10 * 2] * W, view.uv[10 * 2 + 1] * H];
  const chin = [view.uv[152 * 2] * W, view.uv[152 * 2 + 1] * H];
  const up = [top[0] - chin[0], top[1] - chin[1]];
  const found: [number, number, number][] = [];
  for (const k of [0.16, 0.22, 0.28]) {
    for (const side of [-0.12, 0, 0.12]) {
      const c = samplePatch(g, top[0] + up[0] * k - up[1] * side, top[1] + up[1] * k + up[0] * side, 2);
      if (c) found.push(c);
    }
  }
  if (found.length < 3) return null;
  found.sort((a, b) => lum(a) - lum(b));
  // 어두운 쪽 절반의 평균 (배경이 섞여 밝아지는 것을 줄인다)
  const half = found.slice(0, Math.ceil(found.length / 2));
  const out: [number, number, number] = [0, 0, 0];
  for (const c of half) for (let k = 0; k < 3; k++) out[k] += c[k] / half.length;
  return out;
}

export const toHex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

// ---------- 텍스처 굽기 ----------
let baker: THREE.WebGLRenderer | null = null;
function getBaker(): THREE.WebGLRenderer {
  if (!baker) {
    baker = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
    baker.setPixelRatio(1);
    baker.setSize(ATLAS_SIZE, ATLAS_SIZE, false);
    baker.outputColorSpace = THREE.LinearSRGBColorSpace; // 색 변환 없이 사진 값 그대로 다룬다
  }
  return baker;
}

// 가장자리(얼굴 윤곽) 정점은 1, 안쪽으로 두 칸 들어가면 0. 텍스처 가장자리를 피부색으로 녹이는 데 쓴다
let edgeCache: Float32Array | null = null;
export function edgeFactor(): Float32Array {
  if (edgeCache) return edgeCache;
  const count = new Map<string, number>();
  const neighbors: Set<number>[] = Array.from({ length: N_VERTS }, () => new Set());
  for (let i = 0; i < CANON_TRI.length; i += 3) {
    const t = [CANON_TRI[i], CANON_TRI[i + 1], CANON_TRI[i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      count.set(key, (count.get(key) || 0) + 1);
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  const edge = new Float32Array(N_VERTS);
  for (const [key, n] of count) {
    if (n !== 1) continue;
    for (const v of key.split('_')) edge[Number(v)] = 1;
  }
  const ring1: number[] = [];
  for (let i = 0; i < N_VERTS; i++) {
    if (edge[i] === 1) for (const j of neighbors[i]) if (edge[j] === 0) ring1.push(j);
  }
  for (const j of ring1) edge[j] = 0.45;
  edgeCache = edge;
  return edge;
}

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

const ACC_VERT = /* glsl */ `
  attribute vec2 aImg;
  attribute float aW;
  varying vec2 vImg;
  varying float vW;
  void main() {
    vImg = aImg;
    vW = aW;
    gl_Position = vec4(position.xy * 2.0 - 1.0, 0.0, 1.0);
  }`;
const ACC_FRAG = /* glsl */ `
  uniform sampler2D tImg;
  uniform vec3 gain;
  varying vec2 vImg;
  varying float vW;
  void main() {
    float inside = step(0.0, vImg.x) * step(vImg.x, 1.0) * step(0.0, vImg.y) * step(vImg.y, 1.0);
    float w = vW * inside;
    gl_FragColor = vec4(texture2D(tImg, vImg).rgb * gain * w, w);
  }`;
const OUT_VERT = /* glsl */ `
  attribute float aEdge;
  varying float vEdge;
  varying vec2 vUv;
  void main() {
    vEdge = aEdge;
    vUv = position.xy;
    gl_Position = vec4(position.xy * 2.0 - 1.0, 0.0, 1.0);
  }`;
const OUT_FRAG = /* glsl */ `
  uniform sampler2D tAcc;
  uniform vec3 skin;
  uniform vec3 skinRaw;
  uniform float px;
  uniform float smoothing;
  varying float vEdge;
  varying vec2 vUv;
  vec3 pick(vec2 uv) {
    vec4 a = texture2D(tAcc, uv);
    return a.a > 0.0005 ? a.rgb / a.a : skinRaw;
  }
  void main() {
    vec3 c = pick(vUv);
    // 피부 다듬기: 주변과 색이 비슷한 곳만 섞는다 (눈·입·눈썹 윤곽은 남는다)
    vec3 sum = c;
    float total = 1.0;
    for (int i = 0; i < 12; i++) {
      float ang = float(i) * 2.0944 + 0.4;
      float rad = (float(i / 3) + 1.0) * 1.6 * px;
      vec3 s = pick(vUv + vec2(cos(ang), sin(ang)) * rad);
      float w = exp(-dot(s - c, s - c) * 90.0);
      sum += s * w;
      total += w;
    }
    c = mix(c, sum / total, smoothing);
    // 색을 조금 진하게, 대비를 조금 세게
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, 1.18);
    c = (c - 0.5) * 1.06 + 0.5;
    c = mix(c, skin, smoothstep(0.25, 1.0, vEdge));
    // 어느 사진에서도 제대로 안 보인 부위(옆얼굴)는 배경이 묻어나므로 피부색으로 채운다
    c = mix(skin, c, smoothstep(0.03, 0.22, texture2D(tAcc, vUv).a));
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;

export interface BakeResult {
  canvas: HTMLCanvasElement;
  skin: string;
  hair: string | null;
}

/** views[0] 이 정면. 나머지는 정면의 피부색에 밝기를 맞춘 뒤 섞는다 */
export function bakeAtlas(views: AtlasView[]): BakeResult {
  const renderer = getBaker();
  const front = views[0];
  const skinRgb = skinColor(front);
  const hairRgb = hairColor(front);

  const uvPos = new Float32Array(N_VERTS * 3);
  for (let i = 0; i < N_VERTS; i++) {
    uvPos[i * 3] = CANON_UV[i * 2];
    uvPos[i * 3 + 1] = CANON_UV[i * 2 + 1];
  }
  const index = new THREE.BufferAttribute(CANON_TRI, 1);
  const camera = new THREE.Camera();
  const target = new THREE.WebGLRenderTarget(ATLAS_SIZE, ATLAS_SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    colorSpace: THREE.NoColorSpace,
  });
  const trash: { dispose(): void }[] = [target];

  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.autoClear = false;
  for (const view of views) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(uvPos, 3));
    const img = new Float32Array(N_VERTS * 2);
    for (let i = 0; i < N_VERTS; i++) {
      img[i * 2] = view.uv[i * 2];
      img[i * 2 + 1] = 1 - view.uv[i * 2 + 1];
    }
    geo.setAttribute('aImg', new THREE.BufferAttribute(img, 2));
    geo.setAttribute('aW', new THREE.BufferAttribute(view.weight, 1));
    geo.setIndex(index);
    const tex = new THREE.CanvasTexture(view.source);
    tex.colorSpace = THREE.NoColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    // 사진마다 조명이 달라 얼룩지지 않게, 이 사진의 피부색을 정면 사진의 피부색에 맞춘다
    const own = view === front ? skinRgb : skinColor(view, 0.3);
    const gain = new THREE.Vector3(...skinRgb.map((v, k) => Math.max(0.7, Math.min(1.45, v / Math.max(1, own[k])))));
    const mat = new THREE.ShaderMaterial({
      uniforms: { tImg: { value: tex }, gain: { value: gain } },
      vertexShader: ACC_VERT,
      fragmentShader: ACC_FRAG,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    renderer.render(mesh, camera);
    trash.push(geo, tex, mat);
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(uvPos, 3));
  outGeo.setAttribute('aEdge', new THREE.BufferAttribute(edgeFactor(), 1));
  outGeo.setIndex(index);
  const rawVec = new THREE.Vector3(skinRgb[0] / 255, skinRgb[1] / 255, skinRgb[2] / 255);
  // 셰이더가 얼굴에 하는 색 보정(채도·대비)을 피부색에도 똑같이 해야 얼굴과 두상·몸의 색이 이어진다
  const l = lum(skinRgb);
  const styled = skinRgb.map((v) => ((l + (v - l) * 1.18) / 255 - 0.5) * 1.06 + 0.5).map((v) => Math.max(0, Math.min(1, v)));
  const skinVec = new THREE.Vector3(styled[0], styled[1], styled[2]);
  const outMat = new THREE.ShaderMaterial({
    uniforms: { tAcc: { value: target.texture }, skin: { value: skinVec }, skinRaw: { value: rawVec }, px: { value: 1 / ATLAS_SIZE }, smoothing: { value: 0.75 } },
    vertexShader: OUT_VERT,
    fragmentShader: OUT_FRAG,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const outMesh = new THREE.Mesh(outGeo, outMat);
  outMesh.frustumCulled = false;
  renderer.setRenderTarget(null);
  renderer.setClearColor(new THREE.Color(skinVec.x, skinVec.y, skinVec.z), 1);
  renderer.clear();
  renderer.render(outMesh, camera);
  renderer.autoClear = true;
  trash.push(outGeo, outMat);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  for (const t of trash) t.dispose();
  return { canvas, skin: toHex(styled.map((v) => v * 255)), hair: hairRgb ? toHex(hairRgb) : null };
}
