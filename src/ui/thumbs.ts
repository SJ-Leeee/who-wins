// 선수 목록의 얼굴 그림: 3D 머리를 화면 밖에서 한 장씩 찍는다. 같은 얼굴은 다시 찍지 않는다
import * as THREE from 'three';
import { createAvatar } from '../avatar/avatar';
import { loadRig } from '../avatar/rig';
import type { Character } from '../character/types';

const SIZE = 192;
const cache = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
let renderer: THREE.WebGLRenderer | null = null;

const keyOf = (c: Character) => JSON.stringify([c.face, c.color, c.heightCm, c.weightKg]);

async function shoot(c: Character): Promise<string> {
  const rig = await loadRig();
  renderer ??= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.setClearColor(0x1c1c1c, 1);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 1.6));
  const key = new THREE.DirectionalLight(0xfff2e2, 2.2);
  key.position.set(2, 3, 5);
  scene.add(key);
  const av = createAvatar(rig, { ...c, stance: 'orthodox' });
  av.addTo(scene);
  const idle = av.mixer.clipAction(rig.clips.idle);
  idle.play();
  av.mixer.update(0.4);
  av.model.rotation.y = 0.35;
  av.model.updateMatrixWorld(true);
  av.syncHead();
  const head = av.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.17 * (c.heightCm / 175), 0));
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  camera.position.copy(head).add(new THREE.Vector3(0.55, 0.12, 2.1));
  camera.lookAt(head.x, head.y - 0.04, head.z);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/jpeg', 0.85);
  av.dispose();
  return url;
}

/** 얼굴 그림 주소. 찍는 데 수십 ms 걸리므로 차례로 처리한다 */
export function thumbnail(c: Character): Promise<string> {
  const key = keyOf(c);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(() => shoot(c)).then((url) => (cache.set(key, url), url));
  queue = job.catch(() => {});
  return job;
}
