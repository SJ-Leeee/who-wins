// 내 선수 만들기: 얼굴 특징(사진에서 읽거나 직접 조절) → 캐리커처 3D 미리보기 → 이름·체격·스탯을 정해 저장.
// 사진은 특징을 재는 데만 쓰고 저장하지 않는다. 이 브라우저 안에서만 처리하고 어디로도 보내지 않는다.
import { PRESETS } from '../character/presets';
import { newId, saveCustom } from '../character/store';
import { STAT_BUDGET, STAT_KEYS, STAT_LABEL, type Beard, type Character, type FaceData, type HairStyle, type Stats } from '../character/types';
import { MOVE_IDS, MOVES, type MoveId } from '../core/moves';
import { scanFaces } from '../face/build';
import { FEATURE_KEYS, FEATURE_LABEL, neutralFeatures, type FeatureKey } from '../face/features';
import { HAIR_COLORS, SKIN_TONES } from '../face/palette';
import { show } from './app';
import { h, toast } from './dom';
import { createPreview } from './preview';

const COLORS = ['#ff3b30', '#0a84ff', '#30d158', '#ffd60a', '#bf5af2', '#f5f5f5'];
const HAIR: [HairStyle, string][] = [['short', '짧은 머리'], ['buzz', '스포츠'], ['long', '긴 머리'], ['bald', '민머리']];
const BEARDS: [Beard, string][] = [['none', '없음'], ['stubble', '거뭇'], ['mustache', '콧수염'], ['full', '덥수룩']];

function angleLabel(yaw: number, pitch: number): string {
  if (Math.abs(yaw) < 12 && Math.abs(pitch) < 12) return '정면';
  if (Math.abs(yaw) >= Math.abs(pitch)) return `${yaw > 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(yaw))}°`;
  return `${pitch > 0 ? '위' : '아래'} ${Math.round(Math.abs(pitch))}°`;
}

export function creatorScreen(done: () => void): void {
  show((root) => {
    const photos: { url: string; img: HTMLImageElement; label: string }[] = [];
    let scanTicket = 0;
    const face: FaceData = { shape: neutralFeatures(), exag: 0.5, brow: 0.5, beard: 'none', skin: SKIN_TONES[2], hair: HAIR_COLORS[1], hairStyle: 'short' };
    const draft = {
      name: '',
      heightCm: 175,
      weightKg: 70,
      color: COLORS[0],
      stance: 'orthodox' as 'orthodox' | 'southpaw',
      abilityId: PRESETS[0].ability!.id,
      signatureMove: 'cross' as MoveId,
      stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 7])) as Stats,
    };
    const character = (): Character => ({
      id: 'draft',
      name: draft.name || '나',
      stats: { ...draft.stats },
      heightCm: draft.heightCm,
      weightKg: draft.weightKg,
      color: draft.color,
      stance: draft.stance,
      signatureMove: draft.signatureMove,
      ability: PRESETS.find((p) => p.ability!.id === draft.abilityId)!.ability,
      face: { ...face, shape: { ...face.shape } },
      custom: true,
    });

    // ---------- 미리보기 ----------
    const viewer = h('div.viewer');
    const busy = h('div.busy', '몸 모델 불러오는 중...');
    const preview = createPreview(viewer);
    let frame: 'body' | 'face' = 'face';
    preview.frame(frame);
    const frameBtns = h('div.seg.tabs');
    const drawFrame = () => frameBtns.replaceChildren(...(['face', 'body'] as const).map((m) => h(`button${frame === m ? '.on' : ''}`, { onclick: () => ((frame = m), preview.frame(m), drawFrame()) }, m === 'body' ? '전신' : '얼굴')));
    drawFrame();
    viewer.append(busy, frameBtns);
    let bodyTimer: ReturnType<typeof setTimeout> | undefined;
    /** 몸이 바뀌는 값(키·몸무게·색·자세·사거리)이 바뀌면 통째로 다시 만든다 */
    const rebuild = () => {
      clearTimeout(bodyTimer);
      bodyTimer = setTimeout(() => void preview.show(character()), 120);
    };
    let faceRaf = 0;
    /** 얼굴만 바뀌면 머리만 다시 만든다 (슬라이더를 끄는 동안 한 프레임에 한 번) */
    const refreshFace = () => {
      if (faceRaf) return;
      faceRaf = requestAnimationFrame(() => {
        faceRaf = 0;
        preview.setFace(character().face!);
      });
    };
    preview.show(character()).then(() => (busy.hidden = true), (e) => (busy.textContent = '몸 모델을 불러오지 못했습니다: ' + e.message));

    // ---------- 사진 → 특징 ----------
    const photoRow = h('div.photos');
    const photoHint = h('p.hint', '사진은 얼굴 특징을 읽는 데만 쓰고 저장하지 않습니다. 정면 1장이면 되고, 고개를 좌우·위아래로 돌린 사진을 더하면 더 정확합니다. 사진 없이 아래 슬라이더로 만들어도 됩니다.');
    const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    const drawPhotos = () => {
      photoRow.replaceChildren(
        ...photos.map((p, i) =>
          h(
            'div.photo',
            h('img', { src: p.url, alt: '' }),
            h('button', { onclick: () => (URL.revokeObjectURL(p.url), photos.splice(i, 1), void analyze()) }, '✕'),
            h(`small${p.label === '얼굴 못 찾음' ? '.bad' : ''}`, p.label),
          ),
        ),
        h('label.photo.add', { onclick: () => fileInput.click() }, '+'),
      );
    };
    async function analyze() {
      const ticket = ++scanTicket;
      for (const p of photos) p.label = '…';
      drawPhotos();
      if (!photos.length) return;
      busy.textContent = '얼굴 특징 읽는 중...';
      busy.hidden = false;
      try {
        const scan = await scanFaces(photos.map((p) => p.img));
        if (ticket !== scanTicket) return;
        if (!scan) {
          for (const p of photos) p.label = '얼굴 못 찾음';
          toast('사진에서 얼굴을 찾지 못했습니다. 얼굴이 잘 보이는 사진으로 바꿔 주세요');
        } else {
          photos.forEach((p, i) => {
            const v = scan.views.find((x) => x.input === i);
            p.label = v ? angleLabel(v.yaw, v.pitch) : '얼굴 못 찾음';
          });
          Object.assign(face.shape, scan.shape);
          face.detail = scan.detail;
          face.brow = scan.brow;
          face.mouth = scan.mouth;
          face.exag = Math.max(face.exag, 0.6);
          face.skin = scan.skin;
          face.hair = scan.hair;
          face.beard = scan.beard;
          drawFaceControls();
          refreshFace();
          rebuild();
        }
      } catch (e) {
        if (ticket === scanTicket) toast('얼굴 분석에 실패했습니다: ' + (e as Error).message);
      }
      busy.hidden = true;
      drawPhotos();
    }
    fileInput.onchange = async () => {
      for (const file of Array.from(fileInput.files || []).slice(0, 6 - photos.length)) {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.src = url;
        try {
          await img.decode();
          photos.push({ url, img, label: '…' });
        } catch {
          URL.revokeObjectURL(url);
          toast(`${file.name} 은(는) 열 수 없는 사진입니다`);
        }
      }
      fileInput.value = '';
      void analyze();
    };

    // ---------- 얼굴 다듬기 ----------
    const faceBox = h('div.field');
    const seg = <T extends string>(items: [T, string][], cur: T, pick: (v: T) => void) => h('div.seg', ...items.map(([id, label]) => h(`button${cur === id ? '.on' : ''}`, { onclick: () => pick(id) }, label)));
    const swatchRow = (list: string[], cur: string, pick: (c: string) => void) => h('div.swatches', ...list.map((c) => h(`button${cur === c ? '.on' : ''}`, { style: { background: c }, onclick: () => pick(c) })));
    const slider = (value: number, min: number, max: number, set: (v: number) => void) => h('input', { type: 'range', min: String(min * 100), max: String(max * 100), value: String(Math.round(value * 100)), oninput: (e: Event) => (set(Number((e.target as HTMLInputElement).value) / 100), refreshFace()) });
    /** 사진에서 읽은 것 중 평균과 가장 다른 특징 (원리를 보여 주는 요약) */
    const summary = () => {
      const top = FEATURE_KEYS.map((k) => [k, face.shape[k]] as const)
        .filter(([, v]) => Math.abs(v) >= 0.5)
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
        .slice(0, 4)
        .map(([k, v]) => `${FEATURE_LABEL[k][0]} ${FEATURE_LABEL[k][v > 0 ? 2 : 1]}`);
      return h('p.hint', face.detail ? `평균 얼굴과 가장 다른 점: ${top.length ? top.join(' · ') : '두드러진 차이 없음'}. 이 차이와 눈매·턱선 같은 세부 윤곽을 과장해서 그립니다.` : '평균 얼굴에서 시작합니다. 슬라이더를 움직인 만큼 평균과 달라지고, 과장이 그 차이를 키웁니다.');
    };
    function drawFaceControls() {
      const redraw = () => (drawFaceControls(), refreshFace());
      faceBox.replaceChildren(
        summary(),
        h('div.field', h('label', '캐리커처 과장'), slider(face.exag, 0, 1, (v) => (face.exag = v))),
        h('div.field', h('label', '피부색'), swatchRow(SKIN_TONES, face.skin, (c) => ((face.skin = c), redraw(), rebuild()))),
        h('div.field', h('label', '머리 모양'), seg(HAIR, face.hairStyle, (v) => ((face.hairStyle = v), redraw()))),
        h('div.field', h('label', '머리 색'), swatchRow(HAIR_COLORS, face.hair, (c) => ((face.hair = c), redraw()))),
        h('div.field', h('label', '수염'), seg(BEARDS, face.beard, (v) => ((face.beard = v), redraw()))),
        h('div.field', h('label', '눈썹 굵기'), slider(face.brow, 0, 1, (v) => (face.brow = v))),
        h('div.field', h('label', '입 벌림 (웃는 입)'), slider(face.mouth ?? 0, 0, 1, (v) => (face.mouth = v))),
        h('label', { style: { fontSize: '12px', color: 'var(--dim)', fontWeight: '700' } }, '얼굴 특징 (가운데 = 평균)'),
        ...FEATURE_KEYS.map((k: FeatureKey) => {
          const [name, lo, hi] = FEATURE_LABEL[k];
          return h('div.feature', h('span', name), h('small', lo), slider(face.shape[k], -2, 2, (v) => (face.shape[k] = v)), h('small', hi));
        }),
        h(
          'div.seg',
          h('button', { onclick: () => (FEATURE_KEYS.forEach((k) => (face.shape[k] = Math.round((Math.random() * 2 - 1) * 1.6 * 100) / 100)), delete face.detail, (face.mouth = 0), redraw()) }, '무작위'),
          h('button', { onclick: () => (FEATURE_KEYS.forEach((k) => (face.shape[k] = 0)), delete face.detail, (face.mouth = 0), redraw()) }, '평균으로'),
        ),
      );
    }
    drawFaceControls();

    // ---------- 기본 정보 ----------
    const numField = (label: string, key: 'heightCm' | 'weightKg', min: number, max: number) => {
      const input = h('input', { type: 'number', min: String(min), max: String(max), value: String(draft[key]), inputMode: 'numeric' });
      input.onchange = () => {
        draft[key] = Math.max(min, Math.min(max, Math.round(Number(input.value) || draft[key])));
        input.value = String(draft[key]);
        rebuild();
      };
      return h('div.field', h('label', label), input);
    };
    const name = h('input', { type: 'text', maxLength: 12, placeholder: '선수 이름', oninput: () => (draft.name = name.value.trim()) });
    const swatches = h('div.swatches');
    const drawSwatches = () => swatches.replaceChildren(...COLORS.map((c) => h(`button${draft.color === c ? '.on' : ''}`, { style: { background: c }, onclick: () => ((draft.color = c), drawSwatches(), rebuild()) })));
    drawSwatches();
    const stanceSeg = h('div.seg');
    const drawStance = () => stanceSeg.replaceChildren(...(['orthodox', 'southpaw'] as const).map((s) => h(`button${draft.stance === s ? '.on' : ''}`, { onclick: () => ((draft.stance = s), drawStance(), rebuild()) }, s === 'orthodox' ? '오른손잡이' : '왼손잡이')));
    drawStance();
    const moveSel = h('select', { onchange: () => (draft.signatureMove = moveSel.value as MoveId) }, ...MOVE_IDS.map((m) => h('option', { value: m, selected: m === draft.signatureMove }, MOVES[m].label)));
    const abilityDesc = h('p.hint');
    const abilitySel = h('select', { onchange: () => ((draft.abilityId = abilitySel.value), drawAbility()) }, ...PRESETS.map((p) => h('option', { value: p.ability!.id }, p.ability!.name)));
    const drawAbility = () => (abilityDesc.textContent = PRESETS.find((p) => p.ability!.id === draft.abilityId)!.ability!.description);
    drawAbility();

    // ---------- 스탯: 프리셋과 같은 합(49)을 나눠 쓴다 ----------
    const statBox = h('div.field');
    const drawStats = () => {
      const used = STAT_KEYS.reduce((n, k) => n + draft.stats[k], 0);
      const left = STAT_BUDGET - used;
      const step = (k: keyof Stats, d: number) => {
        const v = draft.stats[k] + d;
        if (v < 1 || v > 10 || (d > 0 && left <= 0)) return;
        draft.stats[k] = v;
        drawStats();
        if (k === 'reach') rebuild();
      };
      statBox.replaceChildren(
        h('label', `스탯 — 남은 점수 ${left} / ${STAT_BUDGET} (프리셋 선수와 같은 합)`),
        ...STAT_KEYS.map((k) => h('div.stepper', h('span', STAT_LABEL[k]), h('button', { onclick: () => step(k, -1) }, '−'), h('div.meter', { style: { height: '6px', background: 'rgba(255,255,255,.1)' } }, h('i', { style: { display: 'block', height: '100%', width: `${draft.stats[k] * 10}%`, background: 'var(--neon)' } })), h('button', { onclick: () => step(k, 1), disabled: left <= 0 || draft.stats[k] >= 10 }, '+'), h('b', String(draft.stats[k])))),
      );
    };
    drawStats();

    const save = h('button.btn', {
      onclick: () => {
        if (!draft.name) return toast('선수 이름을 적어 주세요');
        const c = character();
        c.id = newId();
        c.name = draft.name;
        if (!saveCustom(c)) toast('저장 공간이 부족해 이 브라우저에 저장하지 못했습니다');
        done();
      },
    }, '선수 등록');

    root.append(
      h('div.top', h('button.back', { onclick: done }, '‹'), h('h2', '내 선수 만들기')),
      viewer,
      h('div.field', h('label', '사진으로 특징 읽기 (선택)'), photoRow, fileInput, photoHint),
      faceBox,
      h('div.field', h('label', '이름'), name),
      h('div.row2', numField('키 (cm)', 'heightCm', 140, 225), numField('몸무게 (kg)', 'weightKg', 40, 150)),
      h('div.row2', h('div.field', h('label', '트렁크 색'), swatches), h('div.field', h('label', '자세'), stanceSeg)),
      h('div.row2', h('div.field', h('label', '주특기'), moveSel), h('div.field', h('label', '특수능력'), abilitySel)),
      abilityDesc,
      statBox,
      save,
    );
    drawPhotos();
    return () => {
      clearTimeout(bodyTimer);
      cancelAnimationFrame(faceRaf);
      scanTicket++;
      for (const p of photos) URL.revokeObjectURL(p.url);
      preview.dispose();
    };
  });
}
