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
  /** 개발용: 동작 하나의 특정 순간에 멈춰 세운다 */
  play(clip: string, time: number): void;
  /** 지금 모습을 정사각형 그림으로 (목록용 얼굴 그림) */
  snapshot(size?: number): string;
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
      // 얼굴 보기에서는 한 바퀴 돌지 않고 좌우로만 천천히 고개를 돌려 보여준다 (뒤통수·글러브에 가려지지 않게)
      if (!dragging && autoSpin) spin = mode === 'face' ? 0.2 + Math.sin(clock.elapsedTime * 0.7) * 0.55 : spin + dt * 0.5;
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
    play(clip, time) {
      void loadRig().then((rig) => {
        if (!avatar) return;
        avatar.mixer.stopAllAction();
        const a = avatar.mixer.clipAction(rig.clips[clip as keyof typeof rig.clips]);
        a.play();
        a.paused = true;
        a.time = time;
      });
    },
    setSpin(angle) {
      autoSpin = angle === null;
      if (angle !== null) spin = angle;
    },
    frame(m) {
      mode = m;
    },
    snapshot(size = 128) {
      renderer.render(scene, camera);
      const src = renderer.domElement;
      const side = Math.min(src.width, src.height);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d')!;
      g.fillStyle = '#1c1c1c';
      g.fillRect(0, 0, size, size);
      // 얼굴 보기 화면의 가운데 위쪽(머리가 있는 곳)만 잘라낸다
      const crop = side * 0.62;
      g.drawImage(src, (src.width - crop) / 2, src.height * 0.36 - crop / 2, crop, crop, 0, 0, size, size);
      return c.toDataURL('image/jpeg', 0.82);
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
