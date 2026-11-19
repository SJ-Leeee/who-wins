// 경기 무대: 두 선수의 3D 연출. 승패는 여기서 정하지 않는다 — 계산 결과(공방)를 받아 재생만 한다.
// 관전 모드는 runFight 로 한 판을 통째로, PvP 는 라운드마다 playExchange 를 부른다.
// 해커톤판 fight/index.html 의 연출(링 배치, 발 고정·주먹 보정 IK, 카메라 컷, 히트스톱)을 옮겨 왔다.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createAvatar, type Avatar } from '../avatar/avatar';
import { KICKS, MOVE_ANIM, type ClipName, type Rig } from '../avatar/rig';
import type { Character } from '../character/types';
import { MOVES, type MoveId } from '../core/moves';
import { makeFighter, STYLES, type Exchange, type Fighter, type FightResult, type Strike } from '../core/sim';
import { createFx } from './fx';
import { createSound } from './sound';

export class StageClosed extends Error {
  constructor() {
    super('stage closed');
  }
}

interface Actor {
  index: 0 | 1;
  c: Character;
  p: Fighter;
  av: Avatar;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  base: Record<'idle' | 'stepF' | 'stepB' | 'strafeR', THREE.AnimationAction>;
  current: THREE.AnimationAction | null;
  baseW: number;
  baseTarget: number;
  baseRate: number;
  loco: Record<'idle' | 'stepF' | 'stepB' | 'strafeR', number>;
  prevPos: THREE.Vector3 | null;
  hp: number;
  lean: number;
  leanVel: number;
  lookW: number;
  snap: { x: number; z: number; vx: number; vz: number };
  assist: { side: 'Left' | 'Right'; limb: 'hand' | 'foot'; at: number; def: Actor; strength: number; kind: 'head' | 'body' | 'block' } | null;
  feet: Record<string, { planted: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3; t: number }> | null;
}

export interface TapeInfo {
  /** 100판 승수. 있으면 비교 화면에 승률을 보여준다 */
  wins?: [number, number];
}

export interface Stage {
  /** 경기 전 비교 화면 → 얼굴 클로즈업 → FIGHT */
  intro(info?: TapeInfo): Promise<void>;
  /** 공방 사이: 원을 그리며 거리 재기 */
  explore(seconds?: number): Promise<void>;
  /** 공방 하나 재생. KO 로 끝났으면 true */
  playExchange(ex: Exchange): Promise<boolean>;
  /** KO 연출 → 리플레이 → 승자 세리머니 */
  finishKO(winner: 0 | 1, last: Exchange): Promise<void>;
  /** KO 없이 끝남 (판정) */
  finishDecision(winner: 0 | 1): Promise<void>;
  /** 관전: 한 판 전체 */
  runFight(result: FightResult, info?: TapeInfo): Promise<void>;
  setHp(hp: [number, number]): void;
  setRound(text: string): void;
  caption(text: string): void;
  banner(big: string, small?: string): void;
  dispose(): void;
}

const LINES: Record<string, string[]> = {
  hit: ['{a}의 {m}! 정확히 들어갑니다!', '{m} 적중! {d} 흔들려요!', '{a}, {m}로 꽂아 넣습니다!'],
  block: ['{d} 가드로 막아냅니다', '{a}의 {m}, 가드 위로'],
  slip: ['{d} 고개 숙여 피해요!', '{a}의 {m} 허공을 가릅니다'],
  counter: ['{a}의 카운터!', '피하자마자 {a} 반격!'],
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const line = (kind: string, a: string, d: string, m: string) => pick(LINES[kind]).replace('{a}', a).replace('{d}', d).replace('{m}', m);
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

// 발 고정을 켜는 동작 (주먹·피격·막기). 스텝으로 걷는 중이거나 킥·KO 중에는 끈다
const LEG_CLIPS = ['cross', 'hook', 'hit', 'jab', 'upper', 'body', 'bodyhit', 'bighit', 'block'];
const FULL_STEP_SPEED = 0.9;
const LOOK_MAX = 0.6;
// 막기·피하기 동작에서 가드가 올라오기 시작하는 지점 (눈으로 맞춘 값)
const BLOCK_FROM = 0.55;
const DODGE_FROM = 0.1;

export function createStage(container: HTMLElement, rig: Rig, characters: [Character, Character]): Stage {
  container.classList.add('stage');
  const ui = document.createElement('div');
  ui.className = 'st-ui';
  ui.innerHTML = `
    <div class="st-hud" hidden>
      <div class="st-hp"><div class="st-name" data-n="0"></div><div class="st-bar"><i data-b="0"></i></div></div>
      <div class="st-hp right"><div class="st-name" data-n="1"></div><div class="st-bar"><i data-b="1"></i></div></div>
    </div>
    <div class="st-round"></div>
    <div class="st-tag" hidden>REPLAY</div>
    <div class="st-ability"></div>
    <div class="st-caption"></div>
    <div class="st-banner"></div>
    <div class="st-flash"></div>
    <div class="st-tape" hidden></div>`;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => ui.querySelector(sel) as T;

  let W = Math.max(1, container.clientWidth);
  let H = Math.max(1, container.clientHeight);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  container.append(renderer.domElement, ui);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x000000, 14, 45);
  const camera = new THREE.PerspectiveCamera(28, W / H, 0.1, 200);

  // 조명: 위에서 내리꽂는 주광 + 뒤에서 윤곽을 따는 테두리 조명 두 개
  scene.add(new THREE.HemisphereLight(0xa9b2c0, 0x3a1206, 0.7));
  const keyLight = new THREE.DirectionalLight(0xfff4e8, 2.4);
  keyLight.position.set(3, 10, 5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  Object.assign(keyLight.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
  scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0xff5a1f, 2.2);
  rim.position.set(-4, 3, -6);
  scene.add(rim);
  const rimCool = new THREE.DirectionalLight(0xc8d4ff, 1.4);
  rimCool.position.set(5, 4, -5);
  scene.add(rimCool);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x070707, roughness: 0.75, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(80, 60, 0xff5a1f, 0xff5a1f);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.42;
  grid.position.y = 0.01;
  scene.add(grid);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // 블룸은 타격 섬광 같은 아주 밝은 것만 (흰 트렁크·밝은 피부가 번지지 않게)
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.4, 0.9));
  composer.addPass(new OutputPass());
  // 마지막 화면 처리: 가장자리를 어둡게(비네팅) + 아주 약한 필름 입자
  const filmPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec2 p = (vUv - 0.5) * vec2(1.0, 0.85);
        c.rgb *= mix(0.62, 1.0, smoothstep(0.78, 0.22, length(p)));
        float n = fract(sin(dot(vUv * 731.7 + time, vec2(12.9898, 78.233))) * 43758.5453);
        c.rgb += (n - 0.5) * 0.03;
        gl_FragColor = c;
      }`,
  });
  composer.addPass(filmPass);

  const sound = createSound();
  const fx = createFx(scene, camera, ui, () => ({ w: W, h: H }));
  const onPointer = () => sound.unlock();
  addEventListener('pointerdown', onPointer);

  // ---------- 게임 시간 (히트스톱·슬로모션이 모든 것에 적용되도록) ----------
  let alive = true;
  let gameTime = 0;
  let slow = 1;
  let freezeLeft = 0;
  const waiters: { at: number; resolve: () => void; reject: (e: Error) => void }[] = [];
  const timers = new Set<{ id: ReturnType<typeof setTimeout>; reject: (e: Error) => void }>();
  const sleep = (sec: number) =>
    new Promise<void>((resolve, reject) => {
      if (!alive) return reject(new StageClosed());
      waiters.push({ at: gameTime + sec, resolve, reject });
    });
  const realSleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (!alive) return reject(new StageClosed());
      const entry = {
        id: setTimeout(() => {
          timers.delete(entry);
          resolve();
        }, ms),
        reject,
      };
      timers.add(entry);
    });
  /** 기다리지 않고 나중에 실행 (무대가 닫히면 조용히 버린다) */
  const later = (sec: number, fn: () => void) => void sleep(sec).then(fn, () => {});

  // ---------- 선수 ----------
  const clips = rig.clips;
  const actors = characters.map((c, i): Actor => {
    const av = createAvatar(rig, c);
    av.addTo(scene);
    const layer = {} as Actor['base'];
    for (const name of ['idle', 'stepF', 'stepB', 'strafeR'] as const) {
      const a = av.mixer.clipAction(clips[name]);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.time = Math.random() * clips[name].duration;
      a.setEffectiveWeight(name === 'idle' ? 1 : 0);
      a.play();
      layer[name] = a;
    }
    return {
      index: i as 0 | 1, c, p: makeFighter(c), av, model: av.model, mixer: av.mixer, base: layer, current: null,
      baseW: 1, baseTarget: 1, baseRate: 4, loco: { idle: 1, stepF: 0, stepB: 0, strafeR: 0 }, prevPos: null,
      hp: 100, lean: 0, leanVel: 0, lookW: 0, snap: { x: 0, z: 0, vx: 0, vz: 0 }, assist: null, feet: null,
    };
  }) as [Actor, Actor];
  const rangeOf = (a: Actor) => STYLES[a.p.style].range;

  // 동작 층: 기술·방어·반응 같은 한 번짜리 동작. 재생하는 동안 기본 층(대기·스텝)은 줄어든다
  function playAction(f: Actor, name: ClipName, { from = 0, speed = 1, fade = 0.1, once = true } = {}) {
    const action = f.mixer.clipAction(clips[name]);
    if (f.current && f.current !== action) f.current.fadeOut(fade);
    action.reset();
    action.time = from;
    action.timeScale = speed;
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = true;
    action.setEffectiveWeight(1);
    action.fadeIn(fade).play();
    f.current = action;
    f.baseTarget = 0;
    f.baseRate = 1 / Math.max(fade, 0.01);
    return action;
  }
  function toIdle(f: Actor, fade = 0.25) {
    if (!f.current) return;
    f.current.fadeOut(fade);
    f.current = null;
    f.baseTarget = 1;
    f.baseRate = 1 / Math.max(fade, 0.01);
  }

  // 발 스텝: 실제로 움직인 속도를 앞뒤/옆으로 나눠서, 그 방향의 스텝 동작 비중을 올린다
  function updateLoco(f: Actor, dt: number) {
    const change = f.baseTarget - f.baseW;
    const rate = f.baseRate * dt;
    f.baseW += Math.abs(change) < rate ? change : Math.sign(change) * rate;
    const pos = f.model.position;
    if (!f.prevPos) f.prevPos = pos.clone();
    let vF = 0, vS = 0;
    if (dt > 1e-4) {
      const other = actors[1 - f.index];
      const fx = other.model.position.x - pos.x;
      const fz = other.model.position.z - pos.z;
      const len = Math.hypot(fx, fz) || 1;
      const vx = (pos.x - f.prevPos.x) / dt;
      const vz = (pos.z - f.prevPos.z) / dt;
      vF = (vx * fx + vz * fz) / len;
      vS = (vx * -fz + vz * fx) / len;
    }
    f.prevPos.copy(pos);
    const target = { idle: 0, stepF: clamp(vF / FULL_STEP_SPEED, 0, 1), stepB: clamp(-vF / FULL_STEP_SPEED, 0, 1), strafeR: clamp(Math.abs(vS) / FULL_STEP_SPEED, 0, 1) };
    const moving = target.stepF + target.stepB + target.strafeR;
    if (moving > 1) {
      target.stepF /= moving;
      target.stepB /= moving;
      target.strafeR /= moving;
    }
    target.idle = Math.max(0, 1 - moving);
    const k = 1 - Math.exp(-dt * 10);
    for (const key of ['idle', 'stepF', 'stepB', 'strafeR'] as const) f.loco[key] += (target[key] - f.loco[key]) * k;
    const stepScale = clamp(Math.abs(vF) / FULL_STEP_SPEED, 0.7, 1.6);
    f.base.stepF.timeScale = stepScale;
    f.base.stepB.timeScale = stepScale;
    // 오른쪽 옆걸음 동작을 거꾸로 틀면 왼쪽 옆걸음이 된다
    const strafeSpeed = clamp(Math.abs(vS) / FULL_STEP_SPEED, 0.7, 1.6);
    f.base.strafeR.timeScale = vS >= 0 ? strafeSpeed : -strafeSpeed;
    for (const key of ['idle', 'stepF', 'stepB', 'strafeR'] as const) f.base[key].setEffectiveWeight(f.baseW * f.loco[key]);
  }

  // ---------- 링 위 배치: 중심점, 축 각도, 두 선수 사이 거리 ----------
  let tapeMode = false;
  // anchor: 거리를 좁힐 때 제자리에 서 있는 선수 (null이면 둘 다 움직임)
  const ring = { mid: new THREE.Vector3(), theta: 0, omega: 0.25, d: 2.4, dTarget: 2.4, dRate: 2.5, anchor: null as number | null };
  const axisVec = () => new THREE.Vector3(Math.cos(ring.theta), 0, Math.sin(ring.theta));
  // 주먹이 상대 표면에 닿는 거리. 동작 클립의 손이 뻗는 거리 + 상대 머리 앞면까지 + 맞는 부위(머리·몸통)·글러브 반지름
  function contactDistance(att: Actor, def: Actor, move: MoveId) {
    const target = MOVES[move].target === 'body' ? def.av.torsoRadius() : def.av.headRadius();
    const surface = KICKS.includes(move) ? 0 : (target + att.av.gloveRadius()) * 0.55;
    return rig.moveInfo[move].reach * att.av.scale * (1 + (att.av.armScale - 1) * 0.6) + rig.idleHeadZ * def.av.scale + surface - 0.05;
  }
  // 탐색 거리: 두 선수 스타일의 평균 (아웃복서는 멀리, 인파이터는 가까이)
  function neutralDistance() {
    return contactDistance(actors[0], actors[1], 'cross') + 0.75 + (rangeOf(actors[0]) + rangeOf(actors[1])) / 2;
  }

  function updateRing(dt: number) {
    ring.theta += ring.omega * dt;
    const diff = ring.dTarget - ring.d;
    const step = ring.dRate * dt;
    const dChange = Math.abs(diff) < step ? diff : Math.sign(diff) * step;
    ring.d += dChange;
    // 한 선수를 제자리에 두고 다른 선수만 걸어 들어가게 중심점을 옮김
    if (ring.anchor !== null) ring.mid.addScaledVector(axisVec(), ring.anchor === 1 ? -dChange / 2 : dChange / 2);
    ring.mid.multiplyScalar(1 - dt * 0.2);
    const ax = axisVec();
    const [a, b] = actors;
    for (const f of actors) {
      // lean: 상대 쪽으로 밀고 들어가거나(+) 밀려나는(-) 양, 스프링으로 0으로 돌아옴
      f.leanVel += (-f.lean * 30 - f.leanVel * 9) * dt;
      f.lean += f.leanVel * dt;
    }
    let la = a.lean, lb = b.lean;
    const gap = ring.d - la - lb;
    if (gap < 1.0) {
      const push = (1.0 - gap) / 2;
      la -= push;
      lb -= push;
    }
    a.model.position.copy(ring.mid).addScaledVector(ax, -ring.d / 2 + la);
    b.model.position.copy(ring.mid).addScaledVector(ax, ring.d / 2 - lb);
    for (const f of actors) {
      const other = actors[1 - f.index];
      f.model.rotation.y = Math.atan2(other.model.position.x - f.model.position.x, other.model.position.z - f.model.position.z);
      // 경기 전 비교 화면에서는 카메라를 본다
      if (tapeMode) f.model.rotation.y = Math.atan2(camera.position.x - f.model.position.x, camera.position.z - f.model.position.z);
    }
  }

  // ---------- 애니메이션 위에 덧씌우는 보정 (승패와 무관) ----------
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  // 맞았을 때 머리·상체가 꺾이는 효과
  function applySnap(f: Actor, dt: number) {
    const s = f.snap;
    s.vx += (-s.x * 120 - s.vx * 14) * dt;
    s.vz += (-s.z * 120 - s.vz * 14) * dt;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    f.av.head.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(s.x, 0, s.z)));
    f.av.spine.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(s.x * 0.5, 0, s.z * 0.5)));
  }
  const worldPos = (obj: THREE.Object3D) => obj.getWorldPosition(new THREE.Vector3());
  // IK는 모델 기준 좌표에서 계산한다 (좌우 반전·체격 비율이 있어도 깨지지 않게)
  function modelQuat(obj: THREE.Object3D | null, model: THREE.Object3D) {
    const q = new THREE.Quaternion();
    for (let o = obj; o && o !== model; o = o.parent) q.premultiply(o.quaternion);
    return q;
  }
  const localPos = (obj: THREE.Object3D, model: THREE.Object3D) => model.worldToLocal(worldPos(obj));
  function rotateBoneModel(bone: THREE.Object3D, q: THREE.Quaternion, model: THREE.Object3D) {
    const parentQ = modelQuat(bone.parent, model);
    const newQ = q.clone().multiply(modelQuat(bone, model));
    bone.quaternion.copy(parentQ.invert().multiply(newQ));
    bone.updateMatrixWorld(true);
  }
  // 두 뼈 IK: upper(어깨/허벅지) - lower(팔꿈치/무릎) - end(손/발). target, pole 은 월드 기준
  function solveTwoBone(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, targetWorld: THREE.Vector3, poleWorld: THREE.Vector3, model: THREE.Object3D) {
    const s0 = localPos(upper, model);
    const e = localPos(lower, model);
    const h = localPos(end, model);
    const target = model.worldToLocal(targetWorld.clone());
    const base = worldPos(upper);
    const poleDir = model.worldToLocal(base.clone().add(poleWorld)).sub(model.worldToLocal(base.clone()));
    const a = s0.distanceTo(e);
    const b = e.distanceTo(h);
    const toT = target.clone().sub(s0);
    const d = clamp(toT.length(), Math.abs(a - b) + 0.01, (a + b) * 0.999);
    const dir = toT.normalize();
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const pole = poleDir.clone().sub(dir.clone().multiplyScalar(poleDir.dot(dir)));
    if (pole.lengthSq() < 1e-9) pole.set(0, -1, 0);
    pole.normalize();
    const elbowGoal = s0.clone().add(dir.clone().multiplyScalar(cosA * a)).add(pole.multiplyScalar(sinA * a));
    rotateBoneModel(upper, new THREE.Quaternion().setFromUnitVectors(e.clone().sub(s0).normalize(), elbowGoal.clone().sub(s0).normalize()), model);
    const e2 = localPos(lower, model);
    const h2 = localPos(end, model);
    const endGoal = s0.clone().add(dir.clone().multiplyScalar(d));
    rotateBoneModel(lower, new THREE.Quaternion().setFromUnitVectors(h2.clone().sub(e2).normalize(), endGoal.sub(e2).normalize()), model);
  }

  // 머리가 상대 머리를 계속 바라보게: 목 40%, 머리 60%로 나눠 돌리고 최대 35도까지만
  const qIdentity = new THREE.Quaternion();
  const lookFwd = new THREE.Vector3();
  const lookDir = new THREE.Vector3();
  const lookQ = new THREE.Quaternion();
  const lookPart = new THREE.Quaternion();
  function applyLookAt(f: Actor, dt: number) {
    const other = actors[1 - f.index];
    let target = 0;
    if (!tapeMode && f.hp > 0) target = f.current ? 0.5 : 0.85;
    f.lookW += (target - f.lookW) * (1 - Math.exp(-dt * 6));
    if (f.lookW < 0.01) return;
    f.model.updateMatrixWorld(true);
    const from = localPos(f.av.head, f.model);
    lookDir.copy(f.model.worldToLocal(worldPos(other.av.head))).sub(from).normalize();
    lookFwd.set(0, 0, 1).applyQuaternion(modelQuat(f.av.head, f.model)).normalize();
    lookQ.setFromUnitVectors(lookFwd, lookDir);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(lookQ.w)));
    if (angle > LOOK_MAX) lookQ.slerpQuaternions(qIdentity, lookQ.clone(), LOOK_MAX / angle);
    rotateBoneModel(f.av.neck, lookPart.slerpQuaternions(qIdentity, lookQ, 0.4 * f.lookW), f.model);
    rotateBoneModel(f.av.head, lookPart.slerpQuaternions(qIdentity, lookQ, 0.6 * f.lookW), f.model);
  }
  // 지친 자세: 체력이 60 아래로 떨어질수록 상체가 숙여지고 숨이 커지고 대기 동작이 느려진다
  function applyFatigue(f: Actor) {
    if (f.hp <= 0) return;
    const fatigue = clamp((60 - f.hp) / 60, 0, 1);
    f.base.idle.timeScale = 1 - 0.3 * fatigue;
    const breath = Math.sin(gameTime * Math.PI * (1 + fatigue)) * 0.025 * (0.3 + fatigue);
    f.av.spine.quaternion.multiply(tmpQ.setFromEuler(tmpE.set((0.12 * fatigue + breath) * f.baseW, 0, 0)));
    f.av.head.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(0.06 * fatigue * f.baseW, 0, 0)));
  }
  // 몸통이 서로 파고들지 않게: 엉덩이 사이가 너무 가까우면 양쪽으로 살짝 떼어 놓는다
  function separateBodies() {
    const [a, b] = actors;
    const hipsA = worldPos(a.av.bone('Hips'));
    const hipsB = worldPos(b.av.bone('Hips'));
    const dx = hipsB.x - hipsA.x, dz = hipsB.z - hipsA.z;
    const dist = Math.hypot(dx, dz);
    const size = (f: Actor) => (f.c.heightCm / 175) * f.av.girth;
    const minGap = 0.4 * (size(a) + size(b));
    if (dist >= minGap || dist < 1e-4) return;
    const push = (minGap - dist) / 2;
    a.model.position.x -= (dx / dist) * push;
    a.model.position.z -= (dz / dist) * push;
    b.model.position.x += (dx / dist) * push;
    b.model.position.z += (dz / dist) * push;
    a.model.updateMatrixWorld(true);
    b.model.updateMatrixWorld(true);
  }
  // 얼굴 한가운데 (머리를 키웠으므로 목뼈 위치보다 조금 위)
  const headPos = (f: Actor) => f.av.headCenter(new THREE.Vector3());
  /** 몸통 캡슐 (엉덩이 → 가슴) 위에서 p 와 가장 가까운 점 */
  function torsoPoint(f: Actor, p: THREE.Vector3): THREE.Vector3 {
    const a = worldPos(f.av.bone('Hips')).add(new THREE.Vector3(0, 0.05, 0));
    const b = worldPos(f.av.bone('Spine2'));
    const ab = b.clone().sub(a);
    const t = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
    return a.addScaledVector(ab, t);
  }
  /** 발등 (차기가 닿는 곳): 발목과 발끝 사이 */
  const instep = (f: Actor, side: 'Left' | 'Right') => worldPos(f.av.bone(side + 'Foot')).lerp(worldPos(f.av.bone(side + 'ToeBase')), 0.55);
  // 타격 순간 앞뒤로 글러브(차기는 발등)를 상대 표면에 끌어당긴다
  function applyPunchAssist(f: Actor) {
    const a = f.assist;
    if (!a) return;
    const before = a.at - gameTime;
    // 차기는 다리가 길게 휘둘러져서 더 일찍부터 끌어당긴다
    const lead = a.limb === 'foot' ? 0.2 : 0.14;
    if (before > lead || before < -0.1) {
      if (before < -0.1) f.assist = null;
      return;
    }
    const k = easeInOut(clamp(before >= 0 ? 1 - before / lead : 1 + before / 0.1, 0, 1));
    const foot = a.limb === 'foot';
    const hand = f.av.bone(a.side + (foot ? 'Foot' : 'Hand'));
    const glove = foot ? instep(f, a.side) : f.av.gloveCenter(a.side, new THREE.Vector3());
    const gr = foot ? 5 * f.model.scale.y : f.av.gloveRadius();
    // 닿을 자리: 얼굴 표면 / 몸통 표면 / 막는 상대 글러브 표면. 글러브 중심이 그 바깥 gr 만큼에 멈춘다
    let center: THREE.Vector3, radius: number;
    if (a.kind === 'block') {
      const l = a.def.av.gloveCenter('Left', new THREE.Vector3()), r = a.def.av.gloveCenter('Right', new THREE.Vector3());
      center = l.distanceTo(glove) < r.distanceTo(glove) ? l : r;
      radius = a.def.av.gloveRadius();
    } else if (a.kind === 'body') {
      center = torsoPoint(a.def, glove);
      radius = a.def.av.torsoRadius();
    } else {
      center = headPos(a.def);
      radius = a.def.av.headRadius();
    }
    const toMe = glove.clone().sub(center);
    toMe.y *= 0.4;
    toMe.normalize();
    const target = center.clone().addScaledVector(toMe, radius + gr * 0.9);
    // 손목 뼈를 옮기면 글러브도 같이 옮겨진다
    const goal = worldPos(hand).lerp(worldPos(hand).add(target.sub(glove)), k * a.strength);
    const upper = f.av.bone(a.side + (foot ? 'UpLeg' : 'Arm'));
    const lower = f.av.bone(a.side + (foot ? 'Leg' : 'ForeArm'));
    const pole = worldPos(lower).sub(worldPos(upper).lerp(worldPos(hand), 0.5));
    solveTwoBone(upper, lower, hand, goal, pole, f.model);
  }
  // 개발용 측정 (?debug): 관통 깊이, 적중 순간 글러브와 표면 사이 거리
  const debug = new URLSearchParams(location.search).has('debug') ? ((window as any).__fight = { maxPen: 0, pens: [] as number[], contacts: [] as { move: string; result: string; gap: number }[] }) : null;
  function measurePen(): number {
    let worst = 0;
    for (const f of actors) {
      const other = actors[1 - f.index];
      for (const side of ['Left', 'Right'] as const) {
        const push = pushOut(f.av.gloveCenter(side, new THREE.Vector3()), f.av.gloveRadius(), other);
        if (push) worst = Math.max(worst, push.length() / f.model.scale.y);
      }
    }
    return worst;
  }

  // ---------- 관통 막기 ----------
  // 상대의 머리(구)·몸통(캡슐)·글러브(구) 안으로 들어간 내 글러브와 발을 표면 밖으로 밀어낸다 (팔·다리 IK)
  function pushOut(p: THREE.Vector3, r: number, other: Actor): THREE.Vector3 | null {
    let worst: THREE.Vector3 | null = null;
    let depth = 0;
    const test = (c: THREE.Vector3, R: number) => {
      const d = p.clone().sub(c);
      const len = d.length();
      const over = R + r - len;
      if (over > depth) {
        depth = over;
        worst = d.normalize().multiplyScalar(over);
      }
    };
    test(headPos(other), other.av.headRadius());
    test(torsoPoint(other, p), other.av.torsoRadius());
    for (const side of ['Left', 'Right'] as const) test(other.av.gloveCenter(side, new THREE.Vector3()), other.av.gloveRadius() * 0.9);
    return worst;
  }
  function resolveContacts(f: Actor) {
    const other = actors[1 - f.index];
    for (const side of ['Left', 'Right'] as const) {
      const glove = f.av.gloveCenter(side, new THREE.Vector3());
      const push = pushOut(glove, f.av.gloveRadius(), other);
      if (!push) continue;
      const hand = f.av.bone(side + 'Hand');
      const upper = f.av.bone(side + 'Arm');
      const lower = f.av.bone(side + 'ForeArm');
      const pole = worldPos(lower).sub(worldPos(upper).lerp(worldPos(hand), 0.5));
      solveTwoBone(upper, lower, hand, worldPos(hand).add(push), pole, f.model);
    }
    // 발: 발끝·발목·정강이 중간 중 가장 깊이 들어간 만큼 발을 옮긴다
    const footR = 5 * f.model.scale.y;
    for (const side of ['Left', 'Right'] as const) {
      const foot = f.av.bone(side + 'Foot');
      const pts = [worldPos(f.av.bone(side + 'ToeBase')), worldPos(foot), worldPos(f.av.bone(side + 'Leg')).lerp(worldPos(foot), 0.5)];
      let best: THREE.Vector3 | null = null;
      for (const p of pts) {
        const push = pushOut(p, footR, other);
        if (push && (!best || push.lengthSq() > best.lengthSq())) best = push;
      }
      if (!best) continue;
      const up = f.av.bone(side + 'UpLeg'), knee = f.av.bone(side + 'Leg');
      const pole = worldPos(knee).sub(worldPos(up).lerp(worldPos(foot), 0.5));
      solveTwoBone(up, knee, foot, worldPos(foot).add(best), pole, f.model);
    }
  }

  // 발 고정: 애니메이션 발이 너무 멀어지면 짧게 한 걸음
  function applyFeet(f: Actor, dt: number) {
    const locked = f.current ? LEG_CLIPS.includes(f.current.getClip().name) : f.loco.idle > 0.7;
    if (!locked) {
      f.feet = null;
      return;
    }
    if (!f.feet) {
      f.feet = {};
      for (const side of ['Left', 'Right']) {
        const p = worldPos(f.av.bone(side + 'Foot'));
        f.feet[side] = { planted: new THREE.Vector3(p.x, 0, p.z), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 };
      }
    }
    for (const side of ['Left', 'Right']) {
      const ft = f.feet[side];
      const foot = f.av.bone(side + 'Foot');
      const a = worldPos(foot);
      const other = f.feet[side === 'Left' ? 'Right' : 'Left'];
      const dist = Math.hypot(a.x - ft.planted.x, a.z - ft.planted.z);
      if (ft.t >= 1 && dist > 0.16 && (other.t >= 1 || dist > 0.29)) {
        ft.from.copy(ft.planted);
        ft.t = 0;
      }
      let lift = 0;
      if (ft.t < 1) {
        ft.t = Math.min(1, ft.t + dt / 0.13);
        const k = easeInOut(ft.t);
        ft.to.set(a.x, 0, a.z);
        ft.planted.set(ft.from.x + (ft.to.x - ft.from.x) * k, 0, ft.from.z + (ft.to.z - ft.from.z) * k);
        lift = Math.sin(ft.t * Math.PI) * 0.07;
      }
      // 너무 멀리 남겨지면 끌려온다 (다리가 찢어지지 않게)
      const off = new THREE.Vector3(ft.planted.x - a.x, 0, ft.planted.z - a.z);
      if (off.length() > 0.26) {
        off.setLength(0.26);
        ft.planted.set(a.x + off.x, 0, a.z + off.z);
      }
      const target = new THREE.Vector3(ft.planted.x, a.y + lift, ft.planted.z);
      const hip = worldPos(f.av.bone(side + 'UpLeg'));
      const knee = worldPos(f.av.bone(side + 'Leg'));
      solveTwoBone(f.av.bone(side + 'UpLeg'), f.av.bone(side + 'Leg'), foot, target, knee.sub(hip.clone().lerp(a, 0.5)), f.model);
    }
  }

  // ---------- 카메라 ----------
  // busy: 공방 중에는 컷을 바꾸지 않는다. push: 큰 타격 때 잠깐 줌인하는 양
  const cam = { shot: 'side', side: 1, locked: false, busy: false, push: 0, nextCut: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 28, shake: 0, focus: 0 };
  function shotTarget(shot: string): { pos: THREE.Vector3; look: THREE.Vector3; fov: number } {
    const ax = axisVec();
    const perp = new THREE.Vector3(-ax.z, 0, ax.x).multiplyScalar(cam.side);
    const [a, b] = actors;
    const mid = a.model.position.clone().add(b.model.position).multiplyScalar(0.5);
    if (shot === 'low') return { pos: mid.clone().addScaledVector(perp, 8).addScaledVector(ax, cam.side * 1.5).setY(0.45), look: mid.clone().setY(1.9), fov: 34 };
    if (shot === 'wide') return { pos: mid.clone().addScaledVector(perp, 15).addScaledVector(ax, 6).setY(7), look: mid.clone().setY(1.2), fov: 30 };
    if (shot === 'ots0' || shot === 'ots1') {
      const me = actors[shot === 'ots0' ? 0 : 1];
      const other = actors[1 - me.index];
      const toOther = other.model.position.clone().sub(me.model.position).normalize();
      // 앞 선수가 맞는 장면을 가리지 않게: 더 멀리, 더 옆으로, 둘 중 큰 선수의 머리보다 높이
      const top = Math.max(headPos(me).y, headPos(other).y);
      const look = headPos(other).lerp(headPos(me), 0.35).add(new THREE.Vector3(0, -0.45, 0));
      return { pos: me.model.position.clone().addScaledVector(toOther, -7.5).addScaledVector(perp, 3.6).setY(top + 0.5), look, fov: 30 };
    }
    if (shot === 'face0' || shot === 'face1') {
      const me = actors[shot === 'face0' ? 0 : 1];
      const h = headPos(me);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(me.model.quaternion);
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
      return { pos: h.clone().addScaledVector(fwd, 3.4).addScaledVector(side, 0.9).add(new THREE.Vector3(0, 0.1, 0)), look: h.clone().add(new THREE.Vector3(0, -0.1, 0)), fov: 22 };
    }
    if (shot === 'tape') return { pos: mid.clone().addScaledVector(perp, 12.5).setY(2.2), look: mid.clone().setY(0.45), fov: 30 };
    if (shot === 'orbit') {
      const w = actors[cam.focus];
      const a2 = gameTime * 0.35;
      // 쓰러진 상대가 화면을 가리지 않게 위에서 내려다본다
      return { pos: w.model.position.clone().add(new THREE.Vector3(Math.cos(a2) * 6.5, 3.4, Math.sin(a2) * 6.5)), look: w.model.position.clone().setY(1.9), fov: 32 };
    }
    return { pos: mid.clone().addScaledVector(perp, 17).setY(2.3), look: mid.clone().setY(1.55), fov: 26 };
  }
  function cut(shot: string, side?: number) {
    cam.shot = shot;
    cam.side = side ?? (Math.random() < 0.5 ? 1 : -1);
    const t = shotTarget(shot);
    cam.pos.copy(t.pos);
    cam.look.copy(t.look);
    cam.fov = t.fov;
    cam.nextCut = performance.now() / 1000 + rand(3.5, 6);
  }
  // 탐색 중에만 가끔 앵글을 바꾼다. 낮은 앵글은 KO 같은 큰 장면에만 남겨둔다
  function autoCut() {
    if (cam.locked || cam.busy || performance.now() / 1000 < cam.nextCut) return;
    cut(pick(['side', 'side', 'wide', 'ots0', 'ots1'].filter((s) => s !== cam.shot)));
  }
  function updateCamera(realDt: number) {
    const t = shotTarget(cam.shot);
    const k = 1 - Math.exp(-realDt * 5);
    cam.pos.lerp(t.pos, k);
    cam.look.lerp(t.look, Math.min(1, k * 1.5));
    cam.fov += (t.fov - cam.fov) * k;
    const now = performance.now() / 1000;
    const hand = new THREE.Vector3(Math.sin(now * 0.9) * 0.05 + Math.sin(now * 2.3) * 0.02, Math.sin(now * 1.3 + 1) * 0.04, Math.sin(now * 0.7 + 2) * 0.05);
    cam.shake = Math.max(0, cam.shake - realDt * 2.5);
    const sh = cam.shake * cam.shake;
    camera.position.copy(cam.pos).add(hand).add(new THREE.Vector3((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh));
    cam.push = Math.max(0, cam.push - realDt * 5);
    camera.fov = cam.fov - cam.push;
    filmPass.uniforms.time.value = now % 100;
    camera.updateProjectionMatrix();
    camera.lookAt(cam.look);
  }

  // ---------- 화면 표시 ----------
  function updateHud() {
    for (const f of actors) {
      $(`[data-n="${f.index}"]`).textContent = f.c.name;
      const bar = $(`[data-b="${f.index}"]`);
      bar.style.width = Math.max(0, f.hp) + '%';
      bar.style.background = f.c.color;
    }
  }
  let captionTimer: ReturnType<typeof setTimeout> | undefined;
  function caption(text: string) {
    const el = $('.st-caption');
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => (el.style.opacity = '0'), 2200);
  }
  function banner(big: string, small = '') {
    $('.st-banner').innerHTML = big || small ? `<div class="big">${esc(big)}</div><div class="small">${esc(small)}</div>` : '';
  }
  function whiteFlash(amount: number) {
    const el = $('.st-flash');
    el.style.transition = 'none';
    el.style.opacity = String(amount);
    requestAnimationFrame(() => {
      el.style.transition = 'opacity 0.25s';
      el.style.opacity = '0';
    });
  }
  // 특수능력 자막: 같은 능력은 4초 안에 다시 띄우지 않는다
  const abilityShownAt: Record<string, number> = {};
  let abilityTimer: ReturnType<typeof setTimeout> | undefined;
  function abilityCaption(f: Actor, id: string) {
    if (!f.p.ability || f.p.ability.id !== id) return;
    const key = f.index + id;
    if (abilityShownAt[key] !== undefined && gameTime - abilityShownAt[key] < 4) return;
    abilityShownAt[key] = gameTime;
    const el = $('.st-ability');
    el.textContent = `${f.c.name} · ${f.p.ability.name}`;
    el.style.color = f.c.color;
    el.style.opacity = '1';
    clearTimeout(abilityTimer);
    abilityTimer = setTimeout(() => (el.style.opacity = '0'), 1400);
  }

  // ---------- 재생 ----------
  function impact(att: Actor, def: Actor, s: Strike, replay: boolean) {
    const big = s.dmg >= 12 || s.ko;
    freezeLeft = s.ko ? 0.18 : big ? 0.1 : 0.06;
    cam.shake = s.ko ? 1.0 : big ? 0.6 : 0.35;
    if (big) whiteFlash(s.ko ? 0.5 : 0.18);
    def.av.flash(true);
    setTimeout(() => def.av.flash(false), 90);
    const mv = MOVES[s.move];
    // 맞은 자리: 차기는 발, 주먹은 글러브. 상대 쪽 표면으로 붙인다
    const kick = KICKS.includes(s.move);
    const limb = kick ? instep(att, rig.moveInfo[s.move].limb.startsWith('Left') ? 'Left' : 'Right') : att.av.gloveCenter(rig.moveInfo[s.move].limb.startsWith('Left') ? 'Left' : 'Right', new THREE.Vector3());
    const head = mv.target === 'head';
    const center = head ? headPos(def) : torsoPoint(def, limb);
    const dir = center.clone().sub(limb).setY(0).normalize();
    const point = center.clone().addScaledVector(dir, -(head ? def.av.headRadius() : def.av.torsoRadius()) * 0.9);
    const power = s.ko ? 1 : clamp(s.dmg / 18, 0.25, 0.95);
    if (debug) debug.contacts.push({ move: s.move, result: 'hit', gap: Math.round(((limb.distanceTo(center) - (head ? def.av.headRadius() : def.av.torsoRadius()) - (kick ? 5 * att.model.scale.y : att.av.gloveRadius())) / att.model.scale.y) * 10) / 10 });
    fx.hit(point, dir, power, head ? 'head' : 'body');
    sound.hit(head ? 'head' : 'body', 0.6 + 0.4 * power);
    if (s.ko) sound.thud(1.0);
    // 얼굴이 맞은 방향으로 찌그러졌다 돌아온다. 맷집이 약할수록 더
    if (head) def.av.squash(dir, (2.2 + 3.2 * power) / def.p.chin);
    // 휴대폰 진동 (지원하는 기기만)
    try {
      navigator.vibrate?.(s.ko ? [60, 40, 120] : big ? 45 : 20);
    } catch {
      /* 진동 불가 */
    }
    if (big) sound.crowd(s.ko ? 0.45 : 0.22, s.ko ? 3.0 : 1.4);
    // 머리 꺾임은 살짝만 덧씌움 (실제 반응은 피격 동작이 맡음). 맷집이 약하면 더 꺾임
    const sideDir = Math.random() < 0.5 ? 1 : -1;
    const soft = 1 / def.p.chin;
    if (mv.target === 'body') {
      def.snap.vx += 4 * soft;
    } else if (s.move === 'hook' || s.move === 'round') {
      def.snap.vz += sideDir * (big ? 9 : 6) * soft;
      def.snap.vx -= 2 * soft;
    } else {
      def.snap.vx -= (big ? 8 : 6) * soft;
    }
    // 밀려나기: 세게 맞을수록 크게
    def.leanVel -= (big ? 4.5 : 2.5) * soft;
    if (!s.ko) {
      // 맞은 곳과 세기에 따라 다른 피격 동작
      const react = mv.target === 'body' ? 'bodyhit' : big || mv.heavy ? 'bighit' : 'hit';
      playAction(def, react, { from: Math.max(0, rig.hitPeaks[react] - 0.05), speed: 1.15, fade: 0.06 });
      later(react === 'hit' ? 0.55 : 0.8, () => toIdle(def, 0.3));
    }
    if (!replay) {
      def.hp -= s.dmg;
      updateHud();
    }
    // 큰 타격은 컷을 바꾸지 않고 살짝 줌인만
    if (big) cam.push = Math.max(cam.push, s.ko ? 5 : 3);
    void att;
  }

  async function exchange(ex: Exchange, replay: boolean): Promise<boolean> {
    const att = actors[ex.attacker];
    const def = actors[1 - ex.attacker];
    if (!replay && ex.counter) caption(line('counter', att.c.name, def.c.name, ''));
    // 공방 중에는 링을 도는 움직임을 거의 멈춘다 (치면서 미끄러지지 않게)
    const omegaBefore = ring.omega;
    ring.omega *= 0.15;
    // 공방은 읽기 쉬운 앵글로 시작해서 끝날 때까지 컷을 바꾸지 않는다
    if (!cam.locked && !['side', 'wide', 'ots0', 'ots1'].includes(cam.shot)) cut('side');
    cam.busy = true;
    for (let i = 0; i < ex.strikes.length; i++) {
      const s = ex.strikes[i];
      const mv = MOVES[s.move];
      const anim = MOVE_ANIM[s.move];
      const info = rig.moveInfo[s.move];
      // 상대는 제자리, 공격하는 쪽만 거리까지 걸어 들어가기 (스텝 동작이 같이 나옴)
      ring.anchor = def.index;
      ring.dTarget = contactDistance(att, def, s.move) + (s.result === 'slip' ? 0.12 : 0);
      ring.dRate = s.ability === 'breakthrough' ? 6.0 : 3.0;
      for (let k = 0; k < 14 && Math.abs(ring.d - ring.dTarget) > 0.06; k++) await sleep(0.05);
      if (i === 0) await sleep(ex.counter ? 0.03 : 0.1);
      const windup = 0.32;
      const from = Math.max(0, info.t - windup);
      // 와인드업: 준비 동작이 느려짐
      const spd = (anim.speed * att.p.speed) / (s.ability === 'windup' ? 1.3 : 1);
      playAction(att, anim.clip, { from, speed: spd, fade: 0.1 });
      att.leanVel += 1.2;
      const toImpact = (info.t - from) / spd;
      // 머리를 노리는 주먹은 맞는 순간 손을 얼굴로 끌어당긴다
      if (s.result !== 'slip') {
        const kind = s.result === 'block' ? 'block' : mv.target === 'body' ? 'body' : 'head';
        att.assist = { side: info.limb.startsWith('Left') ? 'Left' : 'Right', limb: KICKS.includes(s.move) ? 'foot' : 'hand', at: gameTime + toImpact, def, strength: 1, kind };
      }
      if (s.ability && !replay) abilityCaption(att, s.ability);
      if (s.result === 'slip') {
        await sleep(Math.max(0, toImpact - 0.22));
        playAction(def, 'dodge', { from: DODGE_FROM, speed: 1.4, fade: 0.08 });
        later(0.65, () => toIdle(def, 0.3));
        await sleep(Math.min(0.22, toImpact));
        if (!replay) caption(line('slip', att.c.name, def.c.name, mv.label));
      } else if (s.result === 'block') {
        await sleep(Math.max(0, toImpact - 0.2));
        playAction(def, 'block', { from: BLOCK_FROM, speed: 1.4, fade: 0.08 });
        later(0.6, () => toIdle(def, 0.3));
        await sleep(Math.min(0.2, toImpact));
        def.leanVel -= 1.5;
        def.snap.vx -= 2;
        cam.shake = 0.25;
        freezeLeft = 0.04;
        sound.hit('block', 0.7);
        {
          const g = att.assist ? att.av.gloveCenter(att.assist.side, new THREE.Vector3()) : headPos(def);
          fx.hit(g, g.clone().sub(headPos(att)).setY(0).normalize(), 0.4, 'block');
        }
        if (!replay) {
          def.hp -= s.dmg;
          updateHud();
        }
        // 가드 파괴: 막아도 크게 휘청
        if (s.ability === 'guard_break') {
          playAction(def, 'bighit', { from: Math.max(0, rig.hitPeaks.bighit - 0.05), speed: 1.15, fade: 0.06 });
          later(0.7, () => toIdle(def, 0.3));
          def.leanVel -= 4;
          cam.shake = 0.5;
          sound.thud(0.7);
        } else if (!replay) caption(line('block', att.c.name, def.c.name, mv.label));
      } else {
        await sleep(toImpact);
        impact(att, def, s, replay);
        // 접근 저지: 더 멀리 밀어냄
        if (s.ability === 'keep_out') {
          def.leanVel -= 5;
          ring.dTarget = ring.d + 0.5;
        }
        if (!replay && !s.ko) caption(line('hit', att.c.name, def.c.name, mv.label));
      }
      if (s.ko) {
        ring.anchor = null;
        cam.busy = false;
        return true;
      }
      await sleep(i < ex.strikes.length - 1 ? 0.12 : 0.35);
    }
    ring.anchor = null;
    ring.omega = omegaBefore;
    cam.busy = false;
    toIdle(att, 0.3);
    return false;
  }

  const snapshot = () => ({ mid: ring.mid.clone(), theta: ring.theta, d: ring.d });
  function restore(snap: { mid: THREE.Vector3; theta: number; d: number }) {
    ring.mid.copy(snap.mid);
    ring.theta = snap.theta;
    ring.d = ring.dTarget = snap.d;
    ring.anchor = null;
    for (const f of actors) {
      f.mixer.stopAllAction();
      for (const key of ['idle', 'stepF', 'stepB', 'strafeR'] as const) {
        const a = f.base[key];
        a.reset();
        a.setLoop(THREE.LoopRepeat, Infinity);
        a.setEffectiveWeight(key === 'idle' ? 1 : 0);
        a.play();
      }
      f.current = null;
      f.baseW = f.baseTarget = 1;
      f.loco = { idle: 1, stepF: 0, stepB: 0, strafeR: 0 };
      f.prevPos = null;
      f.lean = f.leanVel = 0;
      f.snap.x = f.snap.z = f.snap.vx = f.snap.vz = 0;
      f.assist = null;
      f.feet = null;
    }
  }
  async function knockout(loser: Actor, winner: Actor, replay: boolean) {
    playAction(loser, 'ko', { from: 0.15, speed: 1.0, fade: 0.08 });
    if (!replay) sound.crowd(0.5, 3.5);
    toIdle(winner, 0.4);
    ring.dRate = 1;
    ring.dTarget = ring.d + 0.4;
    cam.locked = true;
    if (!replay) cut('low');
    slow = 0.22;
    await realSleep(1800);
    slow = 1;
  }

  function tapeHtml(info?: TapeInfo) {
    const [a, b] = actors;
    const row = (l: string, k: string, r: string) => `<div class="row"><div class="l">${esc(l)}</div><div class="k">${k}</div><div class="r">${esc(r)}</div></div>`;
    const body = (f: Actor) => `${f.c.heightCm}cm / ${f.c.weightKg}kg`;
    const reach = (f: Actor) => `${Math.round(f.c.reachCm || f.c.heightCm * f.av.armScale)}cm`;
    return `
      <div class="names"><div style="color:${a.c.color}">${esc(a.c.name)}</div><div class="vs">VS</div><div class="r" style="color:${b.c.color}">${esc(b.c.name)}</div></div>
      ${row(body(a), '신장 / 체중', body(b))}
      ${row(reach(a), '리치', reach(b))}
      ${row(STYLES[a.p.style].label, '스타일', STYLES[b.p.style].label)}
      ${row(MOVES[a.p.special].label, '주특기', MOVES[b.p.special].label)}
      ${row(a.p.ability?.name || '-', '특수능력', b.p.ability?.name || '-')}
      ${info?.wins ? row(`${info.wins[0]}승`, '100판 예측', `${info.wins[1]}승`) : ''}`;
  }

  let lastSnap = snapshot();
  let started = false;
  restore({ mid: new THREE.Vector3(), theta: rand(0, Math.PI * 2), d: 2.4 });
  ring.d = ring.dTarget = neutralDistance();
  updateHud();
  cut('wide');

  const api: Stage = {
    async intro(info) {
      started = true;
      restore({ mid: new THREE.Vector3(), theta: 0, d: 2.2 });
      for (const f of actors) f.hp = 100;
      updateHud();
      banner('');
      $('.st-tag').hidden = true;
      ring.omega = 0;
      cam.locked = true;
      tapeMode = true;
      cut('tape', 1);
      $('.st-tape').innerHTML = tapeHtml(info);
      $('.st-tape').hidden = false;
      $('.st-hud').hidden = true;
      await realSleep(4200);
      $('.st-tape').hidden = true;
      $('.st-hud').hidden = false;
      tapeMode = false;
      // 얼굴 클로즈업
      ring.d = ring.dTarget = neutralDistance() + 1.6;
      for (const f of actors) {
        cut('face' + f.index);
        banner('', f.c.name);
        await realSleep(900);
      }
      banner('');
      cam.locked = false;
      cut('side');
      ring.dTarget = neutralDistance();
      ring.dRate = 2;
      ring.omega = 0.3;
      banner('FIGHT!');
      await sleep(1.0);
      banner('');
    },
    async explore(seconds = rand(0.5, 1.3)) {
      ring.omega = rand(-0.6, 0.6);
      ring.dRate = 1.6;
      ring.dTarget = neutralDistance() + rand(-0.15, 0.3);
      await sleep(seconds);
    },
    async playExchange(ex) {
      if (!started) {
        started = true;
        $('.st-hud').hidden = false;
      }
      lastSnap = snapshot();
      return exchange(ex, false);
    },
    async finishKO(winnerIndex, last) {
      const winner = actors[winnerIndex];
      const loser = actors[1 - winnerIndex];
      loser.hp = 0;
      updateHud();
      await knockout(loser, winner, false);
      banner('KO');
      await realSleep(1300);
      banner('');
      // 리플레이: 마지막 공방을 다른 각도에서 느리게
      restore(lastSnap);
      $('.st-tag').hidden = false;
      cam.locked = true;
      cut('ots' + loser.index, -1);
      slow = 0.45;
      await exchange(last, true);
      await knockout(loser, winner, true);
      $('.st-tag').hidden = true;
      slow = 1;
      await realSleep(900);
      playAction(winner, 'victory', { fade: 0.4, once: false });
      cam.focus = winner.index;
      cut('orbit');
      banner('WINNER', winner.c.name);
      caption('');
    },
    async finishDecision(winnerIndex) {
      const winner = actors[winnerIndex];
      ring.omega = 0;
      banner('판정', '');
      await realSleep(1400);
      playAction(winner, 'victory', { fade: 0.4, once: false });
      cam.locked = true;
      cam.focus = winner.index;
      cut('orbit');
      sound.crowd(0.4, 3);
      banner('WINNER', winner.c.name);
    },
    async runFight(result, info) {
      await api.intro(info);
      api.setRound('ROUND 1');
      let last: Exchange | null = null;
      for (const ex of result.exchanges) {
        if (!ex.counter) await api.explore();
        last = ex;
        if (await api.playExchange(ex)) break;
      }
      await api.finishKO(result.winner, last!);
    },
    setHp(hp) {
      actors[0].hp = hp[0];
      actors[1].hp = hp[1];
      updateHud();
    },
    setRound(text) {
      $('.st-round').textContent = text;
    },
    caption,
    banner,
    dispose() {
      if (!alive) return;
      alive = false;
      const err = new StageClosed();
      for (const w of waiters.splice(0)) w.reject(err);
      for (const t of timers) {
        clearTimeout(t.id);
        t.reject(err);
      }
      timers.clear();
      clearTimeout(captionTimer);
      clearTimeout(abilityTimer);
      removeEventListener('pointerdown', onPointer);
      observer.disconnect();
      sound.close();
      fx.dispose();
      for (const f of actors) f.av.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      ui.remove();
    },
  };

  const clock = new THREE.Clock();
  function loop() {
    if (!alive) return;
    requestAnimationFrame(loop);
    const realDt = Math.min(clock.getDelta(), 0.05);
    let scale = slow;
    if (freezeLeft > 0) {
      freezeLeft -= realDt;
      scale = 0.02;
    }
    const dt = realDt * scale;
    gameTime += dt;
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].at <= gameTime) waiters.splice(i, 1)[0].resolve();
    }
    updateRing(dt);
    for (const f of actors) {
      updateLoco(f, dt);
      f.mixer.update(dt);
      f.av.applyProportions();
      applyLookAt(f, dt);
      applyFatigue(f);
      applySnap(f, dt);
      f.model.updateMatrixWorld(true);
    }
    if (!tapeMode) separateBodies();
    // 머리 위치를 먼저 맞춰 둔다 (주먹 보정·관통 막기가 머리 위치를 쓴다. 팔·다리 IK 는 머리를 움직이지 않는다)
    for (const f of actors) {
      f.av.tick(dt);
      f.av.syncHead();
    }
    for (const f of actors) applyPunchAssist(f);
    for (const f of actors) applyFeet(f, dt);
    // 한 번 밀어내면 다른 충돌체(머리 → 몸통) 안으로 들어갈 수 있어 두 번 반복한다
    if (!tapeMode) for (let pass = 0; pass < 2; pass++) for (const f of actors) resolveContacts(f);
    for (const f of actors) {
      f.model.updateMatrixWorld(true);
      f.av.syncHead();
    }
    fx.update(dt);
    if (debug && !tapeMode) {
      const pen = measurePen();
      debug.maxPen = Math.max(debug.maxPen, pen);
      if (pen > 0.5) debug.pens.push(Math.round(pen * 10) / 10);
    }
    autoCut();
    updateCamera(realDt);
    composer.render();
  }
  const observer = new ResizeObserver(() => {
    W = Math.max(1, container.clientWidth);
    H = Math.max(1, container.clientHeight);
    renderer.setSize(W, H);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  });
  observer.observe(container);
  loop();
  return api;
}
