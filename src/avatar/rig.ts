// 공통 신체 템플릿: 리깅된 몸 하나 + 동작 클립. 모든 선수가 이 뼈대를 쓰고 키·체형·얼굴만 다르다.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { MoveId } from '../core/moves';

const DIR = import.meta.env.BASE_URL + 'anim/';
const CLIP_NAMES = ['idle', 'cross', 'hook', 'kick', 'hit', 'ko', 'victory', 'stepF', 'stepB', 'strafeR', 'jab', 'upper', 'body', 'round', 'block', 'dodge', 'bodyhit', 'bighit'] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

/** 기술의 화면 정보: 쓰는 동작, 닿는 부위, 타격 순간을 찾을 시간 범위, 재생 속도 */
export const MOVE_ANIM: Record<MoveId, { clip: ClipName; limbs: string[]; until?: number; speed: number }> = {
  jab: { clip: 'jab', limbs: ['LeftHand'], until: 0.6, speed: 1.15 },
  cross: { clip: 'cross', limbs: ['LeftHand', 'RightHand'], speed: 1.05 },
  hook: { clip: 'hook', limbs: ['LeftHand', 'RightHand'], speed: 1.0 },
  upper: { clip: 'upper', limbs: ['LeftHand'], speed: 1.0 },
  body: { clip: 'body', limbs: ['LeftHand'], until: 0.6, speed: 1.0 },
  kick: { clip: 'kick', limbs: ['LeftToeBase', 'RightToeBase'], speed: 1.0 },
  round: { clip: 'round', limbs: ['RightToeBase'], speed: 1.15 },
};
export const KICKS: MoveId[] = ['kick', 'round'];

export interface Rig {
  base: THREE.Object3D;
  clips: Record<ClipName, THREE.AnimationClip>;
  /** 기술별 타격 순간(초), 그때 손·발이 나간 거리, 닿는 부위 */
  moveInfo: Record<MoveId, { t: number; reach: number; limb: string }>;
  /** 대기 자세에서 머리가 앞으로 나와 있는 정도 */
  idleHeadZ: number;
  /** 피격 동작에서 머리가 가장 빨리 젖혀지는 순간 */
  hitPeaks: Record<'hit' | 'bighit' | 'bodyhit', number>;
  /** 원본 모델의 키 (모델 단위) */
  rawHeight: number;
  /** 기본 자세(T자)에서 각 뼈의 위치. 원본 메시의 정점과 같은 좌표계 (몸을 새로 만들 때 쓴다) */
  bindPos: Record<string, THREE.Vector3>;
  /** 뼈 이름 → 뼈대 안에서의 번호 (스키닝용) */
  boneIndex: Record<string, number>;
  /** 원래 머리가 있던 자리 (Head 뼈 기준 좌표) */
  head: { center: THREE.Vector3; size: THREE.Vector3 };
}

export function findBone(root: THREE.Object3D, name: string): THREE.Bone {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && (o as THREE.Bone).isBone && o.name === 'mixamorig' + name) found = o as THREE.Bone;
  });
  if (!found) throw new Error('뼈를 찾지 못했습니다: ' + name);
  return found;
}

// 동작을 미리 돌려보고, 손·발이 가장 앞으로 나간 순간(=타격 순간)과 그 거리를 잰다
function probeClip(base: THREE.Object3D, clip: THREE.AnimationClip, limbNames: string[], until = Infinity) {
  const model = SkeletonUtils.clone(base);
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  const bones = limbNames.map((n) => findBone(model, n));
  const v = new THREE.Vector3();
  let best = { z: -Infinity, t: 0, limb: limbNames[0] };
  const end = Math.min(clip.duration, until);
  for (let t = 0; t <= end; t += 1 / 60) {
    mixer.setTime(t);
    model.updateMatrixWorld(true);
    for (const b of bones) {
      b.getWorldPosition(v);
      if (v.z > best.z) best = { z: v.z, t, limb: b.name.replace('mixamorig', '') };
    }
  }
  return best;
}

function probeHitPeak(base: THREE.Object3D, clip: THREE.AnimationClip): number {
  const model = SkeletonUtils.clone(base);
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  const head = findBone(model, 'Head');
  const v = new THREE.Vector3();
  let prevZ: number | null = null;
  let best = { speed: 0, t: 0 };
  for (let t = 0; t <= clip.duration; t += 1 / 60) {
    mixer.setTime(t);
    model.updateMatrixWorld(true);
    head.getWorldPosition(v);
    if (prevZ !== null) {
      const back = (prevZ - v.z) * 60;
      if (back > best.speed) best = { speed: back, t };
    }
    prevZ = v.z;
  }
  return best.t;
}

/**
 * 원본 모델의 머리(Head 뼈에 붙은 정점)를 재고, 목 안쪽으로 접어 넣는다.
 * 그 자리에 사진으로 만든 머리를 붙인다. 지오메트리는 모든 선수가 같이 쓰므로 한 번만 한다.
 */
function replaceHead(base: THREE.Object3D): Rig['head'] {
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const inv = new THREE.Matrix4();
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  let count = 0;
  base.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const hi = mesh.skeleton.bones.findIndex((b) => /Head$/.test(b.name));
    if (hi < 0) return;
    // 메시 좌표 → Head 뼈 좌표
    m.multiplyMatrices(mesh.skeleton.boneInverses[hi], mesh.bindMatrix);
    inv.copy(m).invert();
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const si = mesh.geometry.attributes.skinIndex as THREE.BufferAttribute;
    const sw = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
      if (w < 0.5) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (w >= 0.6) {
        min.min(v);
        max.max(v);
        count++;
      }
      // 뼈 원점(목 위쪽) 근처로 줄여 새 머리 안에 숨긴다. 목과 이어지는 부분은 가중치만큼만
      const k = Math.min(1, (w - 0.5) / 0.3) * 0.82;
      v.multiplyScalar(1 - k).applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  });
  if (count < 30) throw new Error('몸 모델에서 머리를 찾지 못했습니다');
  return { center: min.clone().add(max).multiplyScalar(0.5), size: max.clone().sub(min) };
}

let pending: Promise<Rig> | null = null;

export function loadRig(onProgress?: (done: number, total: number) => void): Promise<Rig> {
  if (pending) return pending;
  pending = (async () => {
    const loader = new FBXLoader();
    const loaded = {} as Record<ClipName, THREE.Group>;
    const clips = {} as Rig['clips'];
    let done = 0;
    onProgress?.(0, CLIP_NAMES.length);
    await Promise.all(
      CLIP_NAMES.map(async (name) => {
        // 동작 파일(Mixamo)은 약관상 레포에 없다. 받는 방법은 README "동작 파일 준비"
        loaded[name] = await loader.loadAsync(`${DIR}${name}.fbx`).catch(() => {
          throw new Error(`동작 파일 public/anim/${name}.fbx 이 없습니다. README 의 "동작 파일 준비"를 보세요.`);
        });
        const clip = loaded[name].animations[0];
        clip.name = name;
        clips[name] = clip;
        onProgress?.(++done, CLIP_NAMES.length);
      }),
    );
    const base = loaded.idle;
    base.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(base, true);
    const rawHeight = box.max.y - box.min.y;
    const moveInfo = {} as Rig['moveInfo'];
    for (const key of Object.keys(MOVE_ANIM) as MoveId[]) {
      const a = MOVE_ANIM[key];
      const r = probeClip(base, clips[a.clip], a.limbs, a.until);
      moveInfo[key] = { t: r.t, reach: r.z, limb: r.limb };
    }
    const idleHeadZ = probeClip(base, clips.idle, ['Head']).z;
    const hitPeaks = { hit: probeHitPeak(base, clips.hit), bighit: probeHitPeak(base, clips.bighit), bodyhit: probeHitPeak(base, clips.bodyhit) };
    const head = replaceHead(base);
    const bindPos: Rig['bindPos'] = {};
    const boneIndex: Rig['boneIndex'] = {};
    let skinned: THREE.SkinnedMesh | null = null;
    base.traverse((o) => {
      if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh;
    });
    if (!skinned) throw new Error('몸 모델에 뼈대가 없습니다');
    const sk = skinned as THREE.SkinnedMesh;
    const m = new THREE.Matrix4();
    sk.skeleton.bones.forEach((b, i) => {
      // 뼈 좌표 → 메시 좌표
      m.multiplyMatrices(sk.skeleton.boneInverses[i], sk.bindMatrix).invert();
      bindPos[b.name.replace('mixamorig', '')] = new THREE.Vector3().setFromMatrixPosition(m);
      boneIndex[b.name.replace('mixamorig', '')] = i;
    });
    return { base, clips, moveInfo, idleHeadZ, hitPeaks, rawHeight, head, bindPos, boneIndex };
  })();
  pending.catch(() => {
    pending = null;
  });
  return pending;
}
