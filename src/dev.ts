// 개발용: /dev.html?m=body|face&a=각도 — 프리셋 6명을 한 화면에 띄운다
import { PRESETS } from './character/presets';
import type { Character } from './character/types';
import { createPreview } from './ui/preview';

const app = document.getElementById('app')!;
app.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#111;height:100vh';
const q = new URLSearchParams(location.search);
(async () => {
  // ?set=local: localStorage 'dev.faces' 에 넣어 둔 얼굴들 (사진 비교용)
  const list = q.get('set') === 'local' ? (JSON.parse(localStorage.getItem('dev.faces') || '[]') as { face: Character['face'] }[]).map((x, i) => ({ ...PRESETS[i % PRESETS.length], face: x.face })) : PRESETS;
  for (const c of list) {
    const box = document.createElement('div');
    box.style.cssText = 'min-height:48vh;position:relative';
    app.appendChild(box);
    const p = createPreview(box);
    p.frame(q.get('m') === 'face' ? 'face' : 'body');
    if (q.has('a')) p.setSpin(Number(q.get('a')));
    await p.show(c);
    if (q.has('clip')) p.play(q.get('clip')!, Number(q.get('t') || 0));
  }
  (window as any).__done = true;
})().catch((e) => ((window as any).__err = String(e)));
