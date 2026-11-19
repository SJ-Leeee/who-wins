// 선수 한 명의 3D 모습: 공통 몸(리그)을 복제해 키·체형·팔 길이를 반영하고, 얼굴 특징으로 만든 머리를 얹는다.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Character, FaceData } from '../character/types';
import { buildHead, DEFAULT_FACE, type Head } from '../face/head';
import { buildBody, REGION_COUNT } from './body';
import { findBone, type Rig } from './rig';
import { outlineMaterial, toonGradient } from './toon';

/** 키 175cm 선수의 화면상 키 */
export const WORLD_HEIGHT = 2.6;
/** 머리를 실제 비율보다 키운다 (캐리커처 비율. 얼굴이 캐릭터의 전부라 멀리서도 알아보게) */
const HEAD_SCALE = 1.5;
const BODY_GLOW = 0.1;

/** 몸무게·키 → 몸 폭 배율 (BMI 18 ≈ 0.92, 22 ≈ 0.98, 31 ≈ 1.13) */
export function girthOf(heightCm: number, weightKg: number): number {
  const bmi = weightKg / (heightCm / 100) ** 2;
  return Math.max(0.86, Math.min(1.3, 0.62 + bmi * 0.0165));
}

/** 사거리 스탯(또는 실제 리치) → 팔 길이 배율 */
export function armScaleOf(c: Character): number {
  if (c.reachCm) return Math.max(0.88, Math.min(1.2, c.reachCm / c.heightCm));
  const pt = Math.min(10, Math.max(1, c.stats.reach || 5));
  return 0.9 + ((pt - 1) / 9) * 0.25;
}

export interface Avatar {
  character: Character;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  /** 전체 크기 배율 (키 반영) */
  scale: number;
  /** 몸 폭 배율 */
  girth: number;
  armScale: number;
  mirror: boolean;
  head: THREE.Bone;
  neck: THREE.Bone;
  spine: THREE.Bone;
  /** 맞았을 때 몸이 붉게 번쩍인다 */
  flash(on: boolean): void;
  bone(name: string): THREE.Bone;
  /** 팔 길이 적용. 애니메이션이 뼈 크기를 덮어쓰므로 매 프레임 mixer.update 뒤에 부른다 */
  applyProportions(): void;
  /** 머리를 목뼈 위치로 옮긴다. 그 프레임의 뼈 보정이 모두 끝난 뒤에 부른다 */
  syncHead(): void;
  setFace(face: FaceData | null): void;
  /** 충돌용: 머리 중심(월드). syncHead 뒤에 정확하다 */
  headCenter(out: THREE.Vector3): THREE.Vector3;
  /** 충돌용 반지름 (월드 단위) */
  headRadius(): number;
  gloveRadius(): number;
  torsoRadius(): number;
  /** 글러브 중심 (손목 뼈보다 주먹 쪽으로 나가 있다) */
  gloveCenter(side: 'Left' | 'Right', out: THREE.Vector3): THREE.Vector3;
  /** 맞은 방향(월드)으로 얼굴이 눌렸다가 튀어나온다 */
  squash(dirWorld: THREE.Vector3, amount: number): void;
  /** 눌림 스프링 진행. 매 프레임 */
  tick(dt: number): void;
  addTo(scene: THREE.Object3D): void;
  dispose(): void;
}

const qTmp = new THREE.Quaternion();

export function createAvatar(rig: Rig, character: Character): Avatar {
  const model = SkeletonUtils.clone(rig.base);
  const skin = new THREE.Color((character.face ?? DEFAULT_FACE).skin);
  const girth = girthOf(character.heightCm, character.weightKg);
  const scale = (WORLD_HEIGHT / rig.rawHeight) * (character.heightCm / 175);
  const mirror = character.stance === 'southpaw';
  // 체형은 몸 메시 자체의 굵기로 표현한다. 모델 배율은 키(전체 크기)와 좌우 반전만
  model.scale.set(scale * (mirror ? -1 : 1), scale, scale);

  // 원본 마네킹 메시는 숨기고, 같은 뼈대에 새로 만든 몸을 입힌다
  let source: THREE.SkinnedMesh | null = null;
  model.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    source ??= mesh;
    mesh.visible = false;
  });
  const src = source as THREE.SkinnedMesh | null;
  if (!src) throw new Error('몸 모델에 뼈대가 없습니다');
  const body = buildBody(rig, girth);
  const geometry = body.geometry.clone();
  const vCount = body.region.length / REGION_COUNT;
  const colors = new Float32Array(vCount * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const gear = new THREE.Color(character.color);
  const paint = () => {
    // 부위: 피부, 트렁크, 글러브, 신발, 허리 밴드
    const palette = [skin, gear, gear, new THREE.Color(0x101216), new THREE.Color(0xe6e6e6)];
    for (let i = 0; i < vCount; i++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < REGION_COUNT; k++) {
        const w = body.region[i * REGION_COUNT + k];
        r += palette[k].r * w;
        g += palette[k].g * w;
        b += palette[k].b * w;
      }
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geometry.attributes.color.needsUpdate = true;
  };
  paint();
  const bodyMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  // 얼굴 텍스처를 은은하게 밝히는 만큼 몸도 밝힌다 (어두운 경기장에서 얼굴만 떠 보이지 않게).
  // 발광 색 = 정점 색 × emissive 라서 신발은 어둡게, 피부는 피부색으로 빛난다
  bodyMat.emissive.setScalar(BODY_GLOW);
  bodyMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;');
  };
  const bodyMesh = new THREE.SkinnedMesh(geometry, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.frustumCulled = false;
  // 외곽선: 같은 몸을 조금 부풀린 뒷면 (단위 cm)
  const lineMat = outlineMaterial(0.55);
  const lineMesh = new THREE.SkinnedMesh(geometry, lineMat);
  lineMesh.frustumCulled = false;
  (src.parent ?? model).add(bodyMesh, lineMesh);
  bodyMesh.bind(src.skeleton, src.bindMatrix);
  lineMesh.bind(src.skeleton, src.bindMatrix);

  const bones: Record<string, THREE.Bone> = {};
  const bone = (name: string) => (bones[name] ??= findBone(model, name));
  const headBone = bone('Head');
  const armScale = armScaleOf(character);

  // 머리: 뼈에 직접 붙이지 않는다 (몸 폭 배율·좌우 반전이 얼굴을 찌그러뜨리지 않게). 매 프레임 위치와 방향만 따라간다
  const headRoot = new THREE.Group();
  let head: Head | null = null;
  /** 머리 중심·반지름 (headRoot 기준) */
  const headLocal = { c: new THREE.Vector3(), r: 1 };
  const sq = { x: 0, v: 0, axis: new THREE.Vector3(0, 0, 1) };
  const setFace = (face: FaceData | null) => {
    if (head) {
      headRoot.remove(head.group);
      head.dispose();
    }
    head = buildHead(face);
    for (const m of head.materials) {
      const mat = m as THREE.MeshStandardMaterial;
      // 어두운 경기장 조명에서도 얼굴이 보이게 사진 자체를 은은하게 밝힌다
      if (mat.map) {
        mat.emissiveMap = mat.map;
        mat.emissive = new THREE.Color(0xffffff);
        mat.emissiveIntensity = 0.1;
      }
    }
    const size = head.box.getSize(new THREE.Vector3());
    const center = head.box.getCenter(new THREE.Vector3());
    const k0 = rig.head.size.y / size.y;
    head.group.scale.setScalar(k0 * HEAD_SCALE);
    // 원래 머리 자리에 맞춘 뒤, 목(뼈 원점)을 기준으로 키운다
    head.group.position.copy(rig.head.center).addScaledVector(center, -k0).multiplyScalar(HEAD_SCALE);
    headRoot.add(head.group);
    headLocal.c.copy(center).multiplyScalar(k0 * HEAD_SCALE).add(head.group.position);
    // 머리는 위아래로 긴 타원이라, 주먹이 닿는 옆·앞 방향 반지름을 쓴다
    headLocal.r = ((size.x + size.z) / 4) * k0 * HEAD_SCALE * 0.92;
    skin.set((face ?? DEFAULT_FACE).skin);
    paint();
  };
  setFace(character.face ?? null);

  const mixer = new THREE.AnimationMixer(model);
  return {
    character, model, mixer, scale, girth, armScale, mirror, bone,
    head: headBone,
    neck: bone('Neck'),
    spine: bone('Spine2'),
    applyProportions() {
      if (armScale === 1) return;
      for (const side of ['Left', 'Right']) {
        bone(side + 'Arm').scale.setScalar(armScale);
        bone(side + 'Hand').scale.setScalar(1 / armScale);
      }
    },
    syncHead() {
      headBone.getWorldPosition(headRoot.position);
      // 방향은 뼈 회전만 이어 곱해 구한다 (배율이 섞인 행렬을 분해하면 얼굴이 기운다)
      const q = qTmp.identity();
      for (let o: THREE.Object3D | null = headBone; o && o !== model; o = o.parent) q.premultiply(o.quaternion);
      if (mirror) q.set(q.x, -q.y, -q.z, q.w);
      // 모델은 항상 장면 바로 아래에 둔다 (부모 변환 없음)
      headRoot.quaternion.copy(model.quaternion).multiply(q);
      // 눌림: 맞은 축으로 납작해지고 나머지 축으로 퍼진다 (만화식 찌그러짐)
      const base = model.scale.y;
      const a = sq.axis;
      headRoot.scale.set(base * (1 - sq.x * a.x + 0.45 * sq.x * (1 - a.x)), base * (1 - sq.x * a.y + 0.45 * sq.x * (1 - a.y)), base * (1 - sq.x * a.z + 0.45 * sq.x * (1 - a.z)));
    },
    headCenter(out) {
      return headRoot.localToWorld(out.copy(headLocal.c));
    },
    headRadius() {
      return headLocal.r * model.scale.y;
    },
    gloveRadius() {
      return 7.4 * model.scale.y;
    },
    torsoRadius() {
      return 12.5 * girth * model.scale.y;
    },
    gloveCenter(side, out) {
      const hand = bone(side + 'Hand').getWorldPosition(out);
      const fore = bone(side + 'ForeArm').getWorldPosition(new THREE.Vector3());
      return hand.addScaledVector(hand.clone().sub(fore).normalize(), 6.2 * model.scale.y);
    },
    squash(dirWorld, amount) {
      const local = dirWorld.clone().applyQuaternion(headRoot.quaternion.clone().invert()).normalize();
      sq.axis.set(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z));
      sq.v += amount;
    },
    tick(dt) {
      // 단단한 스프링: 0.3초 안에 두세 번 출렁이고 멈춘다
      sq.v += (-sq.x * 420 - sq.v * 16) * dt;
      sq.x = Math.max(-0.35, Math.min(0.45, sq.x + sq.v * dt));
    },
    flash(on) {
      on ? bodyMat.emissive.setRGB(0.7, 0.12, 0.05) : bodyMat.emissive.setScalar(BODY_GLOW);
    },
    setFace,
    addTo(scene) {
      scene.add(model);
      scene.add(headRoot);
    },
    dispose() {
      mixer.stopAllAction();
      model.removeFromParent();
      headRoot.removeFromParent();
      head?.dispose();
      geometry.dispose();
      bodyMat.dispose();
      lineMat.dispose();
    },
  };
}
