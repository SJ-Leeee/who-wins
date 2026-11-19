// 타격 효과: 맞은 자리에 터지는 별 모양 섬광, 퍼지는 충격파 고리, 튀는 땀방울, "퍽!" 같은 만화 글자.
// 모두 게임 시간(히트스톱·슬로모션)을 따른다. 글자는 화면 위 HTML 이라 실제 시간으로 움직인다.
import * as THREE from 'three';

function canvasTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 뾰족한 별 (만화 타격 섬광) */
const starTexture = () =>
  canvasTexture((g, s) => {
    const c = s / 2;
    g.translate(c, c);
    const spikes = 9;
    g.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? c * (0.82 + 0.15 * ((i * 7) % 3) / 2) : c * 0.36;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#fff6c8';
    g.fill();
    g.lineWidth = s * 0.03;
    g.strokeStyle = '#ffb02e';
    g.stroke();
    g.beginPath();
    g.arc(0, 0, c * 0.28, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.fill();
  });

const ringTexture = () =>
  canvasTexture((g, s) => {
    g.lineWidth = s * 0.06;
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2);
    g.stroke();
  });

const dropTexture = () =>
  canvasTexture((g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(200,230,255,0.9)');
    grad.addColorStop(1, 'rgba(200,230,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }, 32);

interface Live {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  from: number;
  to: number;
  vel?: THREE.Vector3;
  spin?: number;
}

export interface Fx {
  /** 맞은 자리 효과. power 0~1 */
  hit(point: THREE.Vector3, dirWorld: THREE.Vector3, power: number, kind: 'head' | 'body' | 'block'): void;
  update(dt: number): void;
  dispose(): void;
}

const WORDS = {
  head: ['퍽!', '빡!', '팍!'],
  heavy: ['쾅!', '콰직!', '뻐억!'],
  body: ['퍽!', '쿵!', '훅!'],
  block: ['탁!', '턱!'],
  ko: ['K.O.!'],
};

export function createFx(scene: THREE.Scene, camera: THREE.Camera, ui: HTMLElement, size: () => { w: number; h: number }): Fx {
  const tex = { star: starTexture(), ring: ringTexture(), drop: dropTexture() };
  const mat = (map: THREE.Texture, color = 0xffffff) => new THREE.SpriteMaterial({ map, color, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const live: Live[] = [];
  const spawn = (m: THREE.SpriteMaterial, at: THREE.Vector3, life: number, from: number, to: number, extra: Partial<Live> = {}) => {
    const sprite = new THREE.Sprite(m);
    sprite.position.copy(at);
    sprite.scale.setScalar(from);
    sprite.renderOrder = 10;
    scene.add(sprite);
    live.push({ sprite, age: 0, life, from, to, ...extra });
  };
  const word = (text: string, at: THREE.Vector3, px: number, color: string) => {
    const p = at.clone().project(camera);
    if (p.z > 1) return;
    const { w, h } = size();
    const el = document.createElement('div');
    el.className = 'fx-word';
    el.textContent = text;
    el.style.left = `${((p.x + 1) / 2) * w}px`;
    el.style.top = `${((1 - p.y) / 2) * h}px`;
    el.style.fontSize = `${px}px`;
    el.style.color = color;
    el.style.setProperty('--tilt', `${(Math.random() - 0.5) * 30}deg`);
    ui.append(el);
    setTimeout(() => el.remove(), 700);
  };
  const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

  return {
    hit(point, dir, power, kind) {
      const p = Math.max(0.2, Math.min(1, power));
      if (kind === 'block') {
        spawn(mat(tex.ring, 0xbfd8ff), point, 0.18, 0.1, 0.55);
        word(pick(WORDS.block), point, 22, '#dfe9ff');
        return;
      }
      spawn(mat(tex.star, 0xffffff), point, 0.16 + 0.08 * p, 0.15, 0.55 + 0.6 * p, { spin: (Math.random() - 0.5) * 6 });
      spawn(mat(tex.ring, 0xffd27a), point, 0.22 + 0.1 * p, 0.1, 0.8 + 0.9 * p);
      // 땀방울: 맞은 방향으로 튄다
      const n = kind === 'head' ? Math.round(5 + 8 * p) : 3;
      for (let i = 0; i < n; i++) {
        const v = dir.clone().multiplyScalar(1.5 + Math.random() * 2.5 * p).add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.8, (Math.random() - 0.5) * 2));
        spawn(mat(tex.drop, 0xffffff), point.clone(), 0.35 + Math.random() * 0.25, 0.05 + Math.random() * 0.04, 0.02, { vel: v });
      }
      const ko = power >= 1;
      const text = ko ? pick(WORDS.ko) : p > 0.6 ? pick(WORDS.heavy) : kind === 'body' ? pick(WORDS.body) : pick(WORDS.head);
      word(text, point, Math.round(26 + 26 * p), ko ? '#ff5a1f' : p > 0.6 ? '#ffd23f' : '#ffffff');
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const l = live[i];
        l.age += dt;
        const t = Math.min(1, l.age / l.life);
        const ease = 1 - (1 - t) * (1 - t);
        l.sprite.scale.setScalar(l.from + (l.to - l.from) * ease);
        (l.sprite.material as THREE.SpriteMaterial).opacity = 1 - t * t;
        if (l.spin) (l.sprite.material as THREE.SpriteMaterial).rotation += l.spin * dt;
        if (l.vel) {
          l.vel.y -= 9 * dt;
          l.sprite.position.addScaledVector(l.vel, dt);
        }
        if (t >= 1) {
          scene.remove(l.sprite);
          (l.sprite.material as THREE.SpriteMaterial).dispose();
          live.splice(i, 1);
        }
      }
    },
    dispose() {
      for (const l of live) {
        scene.remove(l.sprite);
        (l.sprite.material as THREE.SpriteMaterial).dispose();
      }
      live.length = 0;
      for (const t of Object.values(tex)) t.dispose();
    },
  };
}
