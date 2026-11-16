// 선수 한 명의 3D 모습: 공통 몸(리그)을 복제해 키·체형·팔 길이를 반영하고, 사진으로 만든 머리를 얹는다.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Character, FaceData } from '../character/types';
import { buildHead, type Head } from '../face/head';
import { findBone, type Rig } from './rig';

/** 키 175cm 선수의 화면상 키 */
export const WORLD_HEIGHT = 2.6;
/** 머리를 실제 비율보다 키운다 (얼굴이 캐릭터의 전부라 멀리서도 알아보게) */
const HEAD_SCALE = 1.32;
const DEFAULT_SKIN = '#c9a184';
const BODY_GLOW = 0.2;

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
  bodyMats: THREE.MeshPhongMaterial[];
  /** 맞았을 때 몸이 붉게 번쩍인다 */
  flash(on: boolean): void;
  bone(name: string): THREE.Bone;
  /** 팔 길이 적용. 애니메이션이 뼈 크기를 덮어쓰므로 매 프레임 mixer.update 뒤에 부른다 */
  applyProportions(): void;
  /** 머리를 목뼈 위치로 옮긴다. 그 프레임의 뼈 보정이 모두 끝난 뒤에 부른다 */
  syncHead(): void;
  setFace(face: FaceData | null): void;
  addTo(scene: THREE.Object3D): void;
  dispose(): void;
}

const qTmp = new THREE.Quaternion();

export function createAvatar(rig: Rig, character: Character): Avatar {
  const model = SkeletonUtils.clone(rig.base);
  const skin = new THREE.Color(character.face?.skin || DEFAULT_SKIN);
  const bodyMats: THREE.MeshPhongMaterial[] = [];
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const cloned = list.map((m) => {
      const c = (m as THREE.MeshPhongMaterial).clone();
      // 관절 부분은 살짝 어둡게 해서 몸의 마디가 읽히게 한다
      c.color.copy(skin).multiplyScalar(c.name.toLowerCase().includes('joint') ? 0.82 : 1);
      // 얼굴 텍스처를 은은하게 밝히는 만큼 몸도 밝힌다 (어두운 경기장에서 얼굴만 떠 보이지 않게)
      c.emissive.copy(c.color).multiplyScalar(BODY_GLOW);
      c.shininess = 12;
      c.specular?.set(0x1a1a1a);
      bodyMats.push(c);
      return c;
    });
    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
  });

  const scale = (WORLD_HEIGHT / rig.rawHeight) * (character.heightCm / 175);
  const girth = girthOf(character.heightCm, character.weightKg);
  const mirror = character.stance === 'southpaw';
  model.scale.set(scale * girth * (mirror ? -1 : 1), scale, scale * girth);

  // 트렁크(허리 띠 + 허벅지)와 글러브: 선수 색
  const H = rig.rawHeight;
  const gearMat = new THREE.MeshStandardMaterial({ color: character.color, roughness: 0.4, emissive: character.color, emissiveIntensity: 0.05 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: character.color, roughness: 0.55, emissive: character.color, emissiveIntensity: 0.05, side: THREE.DoubleSide });
  const gearGeos: THREE.BufferGeometry[] = [];
  const add = (boneName: string, geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.castShadow = true;
    findBone(model, boneName).add(mesh);
    gearGeos.push(geo);
  };
  add('Hips', new THREE.CylinderGeometry(H * 0.088, H * 0.092, H * 0.075, 20, 1, true), shortsMat, -H * 0.005);
  for (const side of ['Left', 'Right']) {
    add(side + 'UpLeg', new THREE.CylinderGeometry(H * 0.06, H * 0.054, H * 0.13, 16, 1, true), shortsMat, H * 0.06);
    add(side + 'Hand', new THREE.SphereGeometry(H * 0.042, 16, 12), gearMat, H * 0.04);
  }

  const bones: Record<string, THREE.Bone> = {};
  const bone = (name: string) => (bones[name] ??= findBone(model, name));
  const headBone = bone('Head');
  const armScale = armScaleOf(character);

  // 머리: 뼈에 직접 붙이지 않는다 (몸 폭 배율·좌우 반전이 얼굴을 찌그러뜨리지 않게). 매 프레임 위치와 방향만 따라간다
  const headRoot = new THREE.Group();
  let head: Head | null = null;
  const setFace = (face: FaceData | null) => {
    if (head) {
      headRoot.remove(head.group);
      head.dispose();
    }
    head = buildHead(face, '#' + skin.getHexString());
    for (const m of head.materials) {
      const mat = m as THREE.MeshStandardMaterial;
      // 어두운 경기장 조명에서도 얼굴이 보이게 사진 자체를 은은하게 밝힌다
      if (mat.map) {
        mat.emissiveMap = mat.map;
        mat.emissive = new THREE.Color(0xffffff);
        mat.emissiveIntensity = 0.3;
      }
    }
    const size = head.box.getSize(new THREE.Vector3());
    const center = head.box.getCenter(new THREE.Vector3());
    const k0 = rig.head.size.y / size.y;
    head.group.scale.setScalar(k0 * HEAD_SCALE);
    // 원래 머리 자리에 맞춘 뒤, 목(뼈 원점)을 기준으로 키운다
    head.group.position.copy(rig.head.center).addScaledVector(center, -k0).multiplyScalar(HEAD_SCALE);
    headRoot.add(head.group);
    if (face) {
      const c = new THREE.Color(face.skin);
      for (const m of bodyMats) {
        m.color.copy(c).multiplyScalar(m.name.toLowerCase().includes('joint') ? 0.82 : 1);
        m.emissive.copy(m.color).multiplyScalar(BODY_GLOW);
      }
    }
  };
  setFace(character.face ?? null);

  const mixer = new THREE.AnimationMixer(model);
  return {
    character, model, mixer, scale, girth, armScale, mirror, bodyMats, bone,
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
      headRoot.scale.setScalar(model.scale.y);
    },
    flash(on) {
      for (const m of bodyMats) on ? m.emissive.setHex(0x661100) : m.emissive.copy(m.color).multiplyScalar(BODY_GLOW);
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
      for (const m of bodyMats) m.dispose();
      for (const g of gearGeos) g.dispose();
      gearMat.dispose();
      shortsMat.dispose();
    },
  };
}
