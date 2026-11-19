// 머리 만들기: 기준 얼굴을 특징값만큼 변형한 얼굴 메시 + 얼굴 윤곽에서 뒤통수까지 이어 붙인 두상 + 머리카락 + 귀.
// 얼굴 그림(눈·눈썹·입)은 face/draw.ts 가 그린 텍스처. 툰 셰이딩과 외곽선으로 몸과 같은 화풍을 맞춘다.
// 단위 cm, 기준 얼굴 좌표계 (+Y 위, +Z 얼굴 앞). 몸에 붙이는 일은 avatar/avatar.ts 가 한다.
import * as THREE from 'three';
import { outlineMaterial, toonGradient } from '../avatar/toon';
import type { FaceData, HairStyle } from '../character/types';
import { CANON_TRI, CANON_UV } from './canonical';
import { drawFace } from './draw';
import { caricatureVerts, decodeDetail, neutralFeatures } from './features';
import { N_VERTS } from './fit';
import { buildHair } from './hair';
import { boundaryLoop } from './topology';

/** 특징이 없는 선수의 얼굴 (평균 얼굴) */
export const DEFAULT_FACE: FaceData = { shape: neutralFeatures(), exag: 0.4, brow: 0.5, beard: 'none', skin: '#e3ae87', hair: '#2c1e17', hairStyle: 'short' };

/** 두상(타원체) 중심과 기본 반지름. 얼굴 윤곽이 이 타원체 위에 거의 얹히도록 잡은 값 */
const SKULL_CENTER = new THREE.Vector3(0, 3.3, -3.6);
const SKULL_RADIUS = new THREE.Vector3(8.1, 10.2, 9.9);
/** 얼굴 윤곽 → 뒤통수로 가는 단계 수 */
const STEPS = 14;
/** 텍스처에서 얼굴 지도 바깥(피부색만 있는 곳) */
const SKIN_UV: [number, number] = [0.5, 0.97];

export interface Head {
  group: THREE.Group;
  /** 머리 전체를 감싸는 상자 (cm). 몸에 맞춰 크기·위치를 잡을 때 쓴다 */
  box: THREE.Box3;
  materials: THREE.Material[];
  dispose(): void;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function slerpDir(a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const cos = Math.max(-1, Math.min(1, a.dot(b)));
  const ang = Math.acos(cos);
  if (ang < 1e-4) return out.copy(a);
  const s = Math.sin(ang);
  return out.copy(a).multiplyScalar(Math.sin((1 - t) * ang) / s).addScaledVector(b, Math.sin(t * ang) / s);
}

export function buildHead(input: FaceData | null): Head {
  const face = input ?? DEFAULT_FACE;
  const verts = caricatureVerts(face.shape, decodeDetail(face.detail), face.exag);
  const skin = face.skin;
  const hairStyle: HairStyle = face.hairStyle;
  const loop = boundaryLoop();
  const L = loop.length;

  // 얼굴 폭에 맞춰 두상 크기를 조금 따라가게 한다 (과장으로 넓어진 얼굴에 작은 두상이 붙지 않게)
  let ringWidth = 0;
  let yMin = Infinity, yMax = -Infinity;
  for (const i of loop) {
    ringWidth = Math.max(ringWidth, Math.abs(verts[i * 3]));
    yMin = Math.min(yMin, verts[i * 3 + 1]);
    yMax = Math.max(yMax, verts[i * 3 + 1]);
  }
  const f = Math.max(0.85, Math.min(1.3, (ringWidth + 0.36) / SKULL_RADIUS.x));
  const rad = new THREE.Vector3(SKULL_RADIUS.x * f, SKULL_RADIUS.y * (1 + (f - 1) * 0.5), SKULL_RADIUS.z * (1 + (f - 1) * 0.5));
  const ellipsoid = (d: THREE.Vector3) => 1 / Math.sqrt((d.x / rad.x) ** 2 + (d.y / rad.y) ** 2 + (d.z / rad.z) ** 2);

  // ---------- 얼굴 + 두상 (한 메시, 텍스처 한 장) ----------
  const ringCount = L * STEPS;
  const total = N_VERTS + ringCount + 1;
  const pos = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  pos.set(verts.subarray(0, N_VERTS * 3));
  uv.set(CANON_UV);
  const back = new THREE.Vector3(0, 0.12, -1).normalize();
  const d = new THREE.Vector3();
  const p = new THREE.Vector3();
  // 윤곽 j번째 정점에서 뒤통수 쪽으로 t(0~1)만큼 간 표면 위의 점 (방향, 반지름). 머리카락도 같은 표면을 쓴다
  const ringDir: THREE.Vector3[] = [];
  const ringR: number[] = [];
  for (let j = 0; j < L; j++) {
    const vi = loop[j] * 3;
    p.set(verts[vi], verts[vi + 1], verts[vi + 2]).sub(SKULL_CENTER);
    ringR.push(p.length());
    ringDir.push(p.clone().normalize());
  }
  const surfaceAt = (j: number, t: number, out: THREE.Vector3): number => {
    slerpDir(ringDir[j], back, t, out).normalize();
    return ringR[j] + (ellipsoid(out) - ringR[j]) * smooth(0, 0.4, t);
  };
  for (let j = 0; j < L; j++) {
    for (let k = 0; k < STEPS; k++) {
      const r = surfaceAt(j, k / STEPS, d);
      const o = (N_VERTS + j * STEPS + k) * 3;
      pos[o] = SKULL_CENTER.x + d.x * r;
      pos[o + 1] = SKULL_CENTER.y + d.y * r;
      pos[o + 2] = SKULL_CENTER.z + d.z * r;
      const ui = (N_VERTS + j * STEPS + k) * 2;
      uv[ui] = SKIN_UV[0];
      uv[ui + 1] = SKIN_UV[1];
    }
  }
  const pole = total - 1;
  const rBack = ellipsoid(back);
  pos[pole * 3] = SKULL_CENTER.x + back.x * rBack;
  pos[pole * 3 + 1] = SKULL_CENTER.y + back.y * rBack;
  pos[pole * 3 + 2] = SKULL_CENTER.z + back.z * rBack;
  uv[pole * 2] = SKIN_UV[0];
  uv[pole * 2 + 1] = SKIN_UV[1];

  const index: number[] = Array.from(CANON_TRI);
  const at = (j: number, k: number) => N_VERTS + (((j % L) + L) % L) * STEPS + k;
  // 윤곽은 얼굴을 앞에서 볼 때 반시계 방향으로 돈다. 바깥을 향하게 감는 방향을 맞춘다
  for (let j = 0; j < L; j++) {
    for (let k = 0; k < STEPS - 1; k++) {
      index.push(at(j, k), at(j, k + 1), at(j + 1, k), at(j + 1, k), at(j, k + 1), at(j + 1, k + 1));
    }
    index.push(at(j, STEPS - 1), pole, at(j + 1, STEPS - 1));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // 두상이 뒤집혀 감겼으면(법선이 안쪽) 그 부분만 뒤집는다
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const probe = at(0, Math.floor(STEPS / 2));
  p.set(pos[probe * 3], pos[probe * 3 + 1], pos[probe * 3 + 2]).sub(SKULL_CENTER);
  if (p.dot(new THREE.Vector3(nrm.getX(probe), nrm.getY(probe), nrm.getZ(probe))) < 0) {
    for (let i = CANON_TRI.length; i < index.length; i += 3) {
      const tmp = index[i + 1];
      index[i + 1] = index[i + 2];
      index[i + 2] = tmp;
    }
    geo.setIndex(index);
    geo.computeVertexNormals();
  }
  // 얼굴 윤곽 정점은 얼굴 쪽·두상 쪽 두 벌이다. 법선을 평균 내서 이음매에 꺾인 선이 안 보이게 한다
  const n2 = geo.attributes.normal as THREE.BufferAttribute;
  for (let j = 0; j < L; j++) {
    const a = loop[j], b = at(j, 0);
    p.set(n2.getX(a) + n2.getX(b), n2.getY(a) + n2.getY(b), n2.getZ(a) + n2.getZ(b)).normalize();
    n2.setXYZ(a, p.x, p.y, p.z);
    n2.setXYZ(b, p.x, p.y, p.z);
  }

  const texture = new THREE.CanvasTexture(drawFace(face));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const gradientMap = toonGradient();
  const headMat = new THREE.MeshToonMaterial({ map: texture, gradientMap });
  const skinMat = new THREE.MeshToonMaterial({ color: skin, gradientMap });
  const line = outlineMaterial(0.22);
  const materials: THREE.Material[] = [headMat, skinMat];
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, headMat), new THREE.Mesh(geo, line));
  const geometries: THREE.BufferGeometry[] = [geo];

  // ---------- 귀 ----------
  const earGeo = new THREE.SphereGeometry(1, 14, 10);
  geometries.push(earGeo);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.scale.set(0.8, 2.6, 1.6);
    ear.position.set(SKULL_CENTER.x + side * rad.x * 0.99, SKULL_CENTER.y - 1.4, SKULL_CENTER.z - 0.4);
    ear.rotation.set(-0.15, side * -0.35, side * -0.12);
    ear.add(new THREE.Mesh(earGeo, outlineMaterial(0.14)));
    group.add(ear);
  }

  // ---------- 머리카락 ----------
  const hair = buildHair({ style: hairStyle, color: face.hair, center: SKULL_CENTER, headPos: pos, fallback: ellipsoid });
  if (hair) group.add(hair.mesh);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = (o as THREE.Mesh).material !== line;
      o.frustumCulled = false;
    }
  });
  const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position as THREE.BufferAttribute);
  return {
    group,
    box,
    materials,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      line.dispose();
      texture.dispose();
      hair?.dispose();
    },
  };
}
