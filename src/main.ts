import { PRESETS } from './character/presets';
import { ensureFace } from './character/store';
import { createPreview } from './ui/preview';

// 임시: 프리셋 얼굴 확인용
const app = document.getElementById('app')!;
app.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#111;height:100vh';
const mode = new URLSearchParams(location.search).get('m') === 'face' ? 'face' : 'body';
(async () => {
  for (const c of PRESETS) {
    const box = document.createElement('div');
    box.style.cssText = 'min-height:45vh;position:relative';
    app.appendChild(box);
    const p = createPreview(box);
    p.frame(mode);
    const a = new URLSearchParams(location.search).get('a');
    if (a !== null) p.setSpin(Number(a));
    const t0 = performance.now();
    const full = await ensureFace(c);
    console.log('[face]', c.id, full.face ? 'ok' : 'FAILED', Math.round(performance.now() - t0) + 'ms', full.face?.skin, full.face?.hair);
    await p.show(full);
  }
  (window as any).__done = true;
})().catch((e) => console.error('[face] error', e));
