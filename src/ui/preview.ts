// 선수 한 명을 돌려 보는 작은 3D 화면 (캐릭터 만들기, 선수 선택)
import * as THREE from 'three';
import { createAvatar, type Avatar } from '../avatar/avatar';
import { loadRig } from '../avatar/rig';
import type { Character, FaceData } from '../character/types';

export interface Preview {
  el: HTMLCanvasElement;
  show(character: Character): Promise<void>;
  setFace(face: FaceData | null): void;
  /** 'body' 전신, 'face' 얼굴 확대 */
  frame(mode: 'body' | 'face'): void;
  /** 각도를 고정한다 (null 이면 다시 천천히 돈다) */
  setSpin(angle: number | null): void;
  dispose(): void;
}

export function createPreview(container: HTMLElement): Preview {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 1.5));
  const key = new THREE.DirectionalLight(0xfff2e2, 2.2);
  key.position.set(3, 6, 6);
  key.castShadow = true;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff5a1f, 1.6);
  rim.position.set(-4, 3, -5);
  scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 48), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  let avatar: Avatar | null = null;
  let mode: 'body' | 'face' = 'body';
  let spin = 0.35;
  let dragging = false;
  let autoSpin = true;
  let lastX = 0;
  let alive = true;
  let ticket = 0;
  const look = new THREE.Vector3(0, 1.4, 0);
  const camPos = new THREE.Vector3(0, 1.6, 10);

  const el = renderer.domElement;
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    spin += (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
  });
  el.addEventListener('pointerup', () => (dragging = false));
  el.addEventListener('pointercancel', () => (dragging = false));

  const resize = () => {
    const w = container.clientWidth || 300, h = container.clientHeight || 400;
    renderer.setSize(w, h, false);
    el.style.width = '100%';
    el.style.height = '100%';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const clock = new THREE.Clock();
  const headPos = new THREE.Vector3();
  const loop = () => {
    if (!alive) return;
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (avatar) {
      if (!dragging && autoSpin) spin += dt * 0.5;
      avatar.model.rotation.y = spin;
      avatar.mixer.update(dt);
      avatar.applyProportions();
      avatar.model.updateMatrixWorld(true);
      avatar.syncHead();
      avatar.head.getWorldPosition(headPos);
      const top = headPos.y + 0.55;
      const want = mode === 'face' ? { look: new THREE.Vector3(0, headPos.y + 0.22, 0), dist: 3.6, y: headPos.y + 0.3 } : { look: new THREE.Vector3(0, top * 0.5, 0), dist: top * 2.55 + 1.2, y: top * 0.62 };
      const k = 1 - Math.exp(-dt * 6);
      look.lerp(want.look, k);
      camPos.lerp(new THREE.Vector3(0, want.y, want.dist), k);
      camera.position.copy(camPos);
      camera.lookAt(look);
    }
    renderer.render(scene, camera);
  };
  loop();

  return {
    el,
    async show(character) {
      const mine = ++ticket;
      const rig = await loadRig();
      if (!alive || mine !== ticket) return;
      avatar?.dispose();
      avatar = createAvatar(rig, character);
      avatar.addTo(scene);
      const idle = avatar.mixer.clipAction(rig.clips.idle);
      idle.play();
    },
    setFace(face) {
      avatar?.setFace(face);
    },
    setSpin(angle) {
      autoSpin = angle === null;
      if (angle !== null) spin = angle;
    },
    frame(m) {
      mode = m;
    },
    dispose() {
      alive = false;
      observer.disconnect();
      avatar?.dispose();
      renderer.dispose();
      el.remove();
    },
  };
}
