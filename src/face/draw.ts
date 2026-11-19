// 얼굴 그림: 펼친 얼굴 지도(UV) 위에 눈·눈썹·코·입·수염을 우리 화풍으로 그린다.
// 그림은 늘 기준 얼굴 위치에 그리고, 3D 얼굴이 특징값만큼 변형되면서 그림도 같이 늘어난다.
import type { FaceData } from '../character/types';
import { CANON_UV } from './canonical';
import { BROW_L, BROW_R, EYE_L, EYE_R, LIPS_OUTER, LIPS_SEAM, LM, JAW_LINE } from './features';
import { mixHex } from './palette';

export const FACE_TEX = 512;
const S = FACE_TEX;
type P = [number, number];
const at = (i: number): P => [CANON_UV[i * 2] * S, (1 - CANON_UV[i * 2 + 1]) * S];
const centerOf = (pts: P[]): P => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
const scaleAround = (pts: P[], c: P, kx: number, ky = kx): P[] => pts.map(([x, y]) => [c[0] + (x - c[0]) * kx, c[1] + (y - c[1]) * ky]);

function path(g: CanvasRenderingContext2D, pts: P[], close = true) {
  g.beginPath();
  // 꼭짓점 사이를 중점으로 잇는 곡선 (각진 다각형이 아니라 부드러운 선)
  const n = pts.length;
  if (!close) {
    g.moveTo(...pts[0]);
    for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.lineTo(...pts[n - 1]);
    return;
  }
  const mid = (i: number): P => [(pts[i][0] + pts[(i + 1) % n][0]) / 2, (pts[i][1] + pts[(i + 1) % n][1]) / 2];
  g.moveTo(...mid(n - 1));
  for (let i = 0; i < n; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], ...mid(i));
  g.closePath();
}

function drawEye(g: CanvasRenderingContext2D, ids: number[], outerFirst: boolean) {
  const raw = ids.map(at);
  const c = centerOf(raw);
  // 만화 눈: 실제보다 크고 둥글게
  const pts = scaleAround(raw, c, 1.42, 2.25);
  const w = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
  const h = Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]));
  g.save();
  path(g, pts);
  g.fillStyle = '#fbfaf7';
  g.fill();
  g.clip();
  const r = Math.min(h * 0.5, w * 0.3);
  const ic: P = [c[0], c[1] + h * 0.06];
  g.fillStyle = '#3b2a21';
  g.beginPath();
  g.arc(ic[0], ic[1], r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#100b09';
  g.beginPath();
  g.arc(ic[0], ic[1], r * 0.5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(ic[0] + r * 0.35, ic[1] - r * 0.4, r * 0.24, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // 윗눈꺼풀: 굵은 선, 바깥 꼬리를 살짝 빼준다. ids 의 앞 절반이 아래, 뒤 절반이 위
  const half = ids.length / 2;
  const upper = [...pts.slice(half), pts[0]];
  g.strokeStyle = '#1a1210';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = S * 0.011;
  path(g, upper, false);
  g.stroke();
  const outer = outerFirst ? pts[0] : upper[upper.length - 1];
  const dir = outer[0] < c[0] ? -1 : 1;
  g.beginPath();
  g.moveTo(...outer);
  g.lineTo(outer[0] + dir * S * 0.012, outer[1] - S * 0.008);
  g.stroke();
  g.lineWidth = S * 0.0035;
  g.strokeStyle = 'rgba(40,25,20,0.55)';
  path(g, pts.slice(0, half + 1), false);
  g.stroke();
}

function drawBrow(g: CanvasRenderingContext2D, b: { upper: number[]; lower: number[] }, thick: number, color: string) {
  const up = b.upper.map(at), low = b.lower.map(at);
  const mid = up.map((p, i): P => [(p[0] + low[i][0]) / 2, (p[1] + low[i][1]) / 2]);
  const k = 0.45 + 1.1 * thick;
  const pts: P[] = [...up.map((p, i): P => [mid[i][0] + (p[0] - mid[i][0]) * k, mid[i][1] + (p[1] - mid[i][1]) * k]), ...low.map((p, i): P => [mid[i][0] + (p[0] - mid[i][0]) * k, mid[i][1] + (p[1] - mid[i][1]) * k]).reverse()];
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = S * 0.006;
  g.lineJoin = 'round';
  path(g, pts);
  g.fill();
  g.stroke();
}

function beardMask(g: CanvasRenderingContext2D) {
  const pts = [...JAW_LINE.map(at), at(425), at(164), at(205)];
  path(g, pts);
}

/** 털 결 느낌의 얼룩 (수염) */
function speckle(g: CanvasRenderingContext2D, color: string, density: number, alpha: number) {
  g.fillStyle = color;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < density; i++) {
    g.globalAlpha = alpha * (0.5 + rnd() * 0.5);
    g.fillRect(rnd() * S, rnd() * S, 1.5 + rnd() * 1.5, 1.5 + rnd() * 2.5);
  }
  g.globalAlpha = 1;
}

export function drawFace(face: FaceData): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = face.skin;
  g.fillRect(0, 0, S, S);

  // 볼 홍조
  for (const i of [50, 280]) {
    const [x, y] = at(i);
    const grad = g.createRadialGradient(x, y, 0, x, y, S * 0.07);
    grad.addColorStop(0, 'rgba(225,95,90,0.16)');
    grad.addColorStop(1, 'rgba(225,95,90,0)');
    g.fillStyle = grad;
    g.fillRect(x - S * 0.08, y - S * 0.08, S * 0.16, S * 0.16);
  }

  // 수염 (입술보다 먼저)
  const beardColor = mixHex(face.hair, face.skin, 0.12);
  if (face.beard === 'stubble' || face.beard === 'full') {
    g.save();
    beardMask(g);
    g.clip();
    if (face.beard === 'full') {
      g.fillStyle = beardColor;
      g.globalAlpha = 0.95;
      g.fillRect(0, 0, S, S);
      g.globalAlpha = 1;
      speckle(g, mixHex(face.hair, '#000000', 0.3), 2500, 0.6);
    } else {
      g.fillStyle = beardColor;
      g.globalAlpha = 0.18;
      g.fillRect(0, 0, S, S);
      g.globalAlpha = 1;
      speckle(g, beardColor, 5000, 0.45);
    }
    g.restore();
  }

  // 입
  const lipColor = mixHex(face.skin, '#b04a46', 0.42);
  path(g, LIPS_OUTER.map(at));
  g.fillStyle = lipColor;
  g.fill();
  g.strokeStyle = mixHex(lipColor, '#000000', 0.25);
  g.lineWidth = S * 0.003;
  g.stroke();
  // 벌린 입: 입술 사이를 아래로 벌려 입속과 윗니를 그린다 (양 끝은 붙어 있고 가운데가 가장 크게 벌어진다)
  const open = face.mouth ?? 0;
  const seam = LIPS_SEAM.map(at);
  if (open > 0.05) {
    const lower = seam.map(([x, y], i): P => [x, y + Math.sin((Math.PI * i) / (seam.length - 1)) * open * S * 0.05]);
    g.save();
    path(g, [...seam, ...lower.slice(1, -1).reverse()]);
    g.fillStyle = '#4a1716';
    g.fill();
    g.clip();
    g.fillStyle = '#fbf8f2';
    g.beginPath();
    g.moveTo(seam[0][0], seam[0][1]);
    for (const [x, y] of seam) g.lineTo(x, y);
    for (let i = seam.length - 1; i >= 0; i--) g.lineTo(seam[i][0], seam[i][1] + (lower[i][1] - seam[i][1]) * 0.55);
    g.fill();
    g.restore();
  }
  g.strokeStyle = '#3a1c19';
  g.lineWidth = S * 0.006;
  g.lineCap = 'round';
  path(g, seam, false);
  g.stroke();
  if (face.beard === 'mustache') {
    const upper = LIPS_OUTER.slice(0, 11).map(at).map(([x, y]): P => [x, y - S * 0.022]);
    g.strokeStyle = beardColor;
    g.lineWidth = S * 0.03;
    path(g, upper, false);
    g.stroke();
  }

  // 코: 콧구멍 두 개와 코끝 아래 그림자
  const nostrilColor = mixHex(face.skin, '#3a1f17', 0.55);
  for (const side of [64, 294]) {
    const a = at(side), b = at(LM.sub);
    g.fillStyle = nostrilColor;
    g.beginPath();
    g.ellipse(a[0] + (b[0] - a[0]) * 0.4, a[1] + (b[1] - a[1]) * 0.35, S * 0.011, S * 0.0065, 0, 0, Math.PI * 2);
    g.fill();
  }

  // 눈썹·눈
  const browColor = mixHex(face.hair, '#000000', 0.15);
  drawBrow(g, BROW_R, face.brow, browColor);
  drawBrow(g, BROW_L, face.brow, browColor);
  drawEye(g, EYE_R, true);
  drawEye(g, EYE_L, true);
  return c;
}
