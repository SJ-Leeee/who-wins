// 내 선수 만들기: 사진 몇 장 → 얼굴(3D) → 공통 몸에 얹어 미리보기 → 이름·체격·스탯을 정해 저장.
// 사진은 이 브라우저 안에서만 처리하고 어디로도 보내지 않는다.
import { PRESETS } from '../character/presets';
import { newId, saveCustom } from '../character/store';
import { STAT_BUDGET, STAT_KEYS, STAT_LABEL, type Character, type HairStyle, type Stats } from '../character/types';
import { MOVE_IDS, MOVES, type MoveId } from '../core/moves';
import { composeFace, scanFaces, type FaceScan } from '../face/build';
import { show } from './app';
import { h, toast } from './dom';
import { createPreview } from './preview';

const COLORS = ['#ff3b30', '#0a84ff', '#30d158', '#ffd60a', '#bf5af2', '#f5f5f5'];
const HAIR: [HairStyle, string][] = [['short', '짧은 머리'], ['long', '긴 머리'], ['bald', '민머리']];

function angleLabel(yaw: number, pitch: number): string {
  if (Math.abs(yaw) < 12 && Math.abs(pitch) < 12) return '정면';
  if (Math.abs(yaw) >= Math.abs(pitch)) return `${yaw > 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(yaw))}°`;
  return `${pitch > 0 ? '위' : '아래'} ${Math.round(Math.abs(pitch))}°`;
}

export function creatorScreen(done: () => void): void {
  show((root) => {
    const photos: { url: string; img: HTMLImageElement }[] = [];
    let scan: FaceScan | null = null;
    let scanTicket = 0;
    const draft = {
      name: '',
      heightCm: 175,
      weightKg: 70,
      color: COLORS[0],
      stance: 'orthodox' as 'orthodox' | 'southpaw',
      abilityId: PRESETS[0].ability!.id,
      signatureMove: 'cross' as MoveId,
      stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 7])) as Stats,
      exaggeration: 0.45,
      hairStyle: 'short' as HairStyle,
      hairColor: '',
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
      face: scan ? composeFace(scan, { exaggeration: draft.exaggeration, hairStyle: draft.hairStyle, hairColor: draft.hairColor || undefined }) : null,
      custom: true,
    });

    // ---------- 미리보기 ----------
    const viewer = h('div.viewer');
    const busy = h('div.busy', '몸 모델 불러오는 중...');
    const preview = createPreview(viewer);
    let frame: 'body' | 'face' = 'body';
    const frameBtns = h('div.seg.tabs');
    const drawFrame = () => frameBtns.replaceChildren(...(['body', 'face'] as const).map((m) => h(`button${frame === m ? '.on' : ''}`, { onclick: () => ((frame = m), preview.frame(m), drawFrame()) }, m === 'body' ? '전신' : '얼굴')));
    drawFrame();
    viewer.append(busy, frameBtns);
    let bodyTimer: ReturnType<typeof setTimeout> | undefined;
    /** 몸이 바뀌는 값(키·몸무게·색·자세·사거리)이 바뀌면 통째로 다시 만든다 */
    const rebuild = () => {
      clearTimeout(bodyTimer);
      bodyTimer = setTimeout(() => void preview.show(character()), 120);
    };
    const refreshFace = () => preview.setFace(character().face ?? null);
    preview.show(character()).then(() => (busy.hidden = true), (e) => (busy.textContent = '몸 모델을 불러오지 못했습니다: ' + e.message));

    // ---------- 사진 ----------
    const photoRow = h('div.photos');
    const photoHint = h('p.hint', '정면 사진 1장이면 됩니다. 고개를 왼쪽·오른쪽·위·아래로 돌린 사진을 더 넣으면 옆모습과 코·턱 깊이가 정확해집니다. 사진은 기기 밖으로 나가지 않습니다.');
    const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    const drawPhotos = () => {
      photoRow.replaceChildren(
        ...photos.map((p, i) => {
          const view = scan?.views.find((v) => v.input === i);
          const failed = scan?.failed.includes(i);
          return h(
            'div.photo',
            h('img', { src: p.url, alt: '' }),
            h('button', { onclick: () => (URL.revokeObjectURL(p.url), photos.splice(i, 1), void analyze()) }, '✕'),
            h(`small${failed ? '.bad' : ''}`, failed ? '얼굴 못 찾음' : view ? angleLabel(view.yaw, view.pitch) : '…'),
          );
        }),
        h('label.photo.add', { onclick: () => fileInput.click() }, '+'),
      );
    };
    async function analyze() {
      const ticket = ++scanTicket;
      drawPhotos();
      if (!photos.length) {
        scan = null;
        refreshFace();
        return;
      }
      busy.textContent = '얼굴 분석 중...';
      busy.hidden = false;
      try {
        const result = await scanFaces(photos.map((p) => p.img));
        if (ticket !== scanTicket) return;
        scan = result;
        if (!result) toast('사진에서 얼굴을 찾지 못했습니다. 얼굴이 잘 보이는 사진으로 바꿔 주세요');
        else if (!draft.hairColor && result.hair) hairColor.value = result.hair;
      } catch (e) {
        if (ticket !== scanTicket) return;
        scan = null;
        toast('얼굴 분석에 실패했습니다: ' + (e as Error).message);
      }
      busy.hidden = true;
      drawPhotos();
      refreshFace();
      if (scan) {
        frame = 'face';
        preview.frame('face');
        drawFrame();
      }
    }
    fileInput.onchange = async () => {
      for (const file of Array.from(fileInput.files || []).slice(0, 6 - photos.length)) {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.src = url;
        try {
          await img.decode();
          photos.push({ url, img });
        } catch {
          URL.revokeObjectURL(url);
          toast(`${file.name} 은(는) 열 수 없는 사진입니다`);
        }
      }
      fileInput.value = '';
      void analyze();
    };

    // ---------- 얼굴 다듬기 ----------
    const hairSeg = h('div.seg');
    const drawHair = () => hairSeg.replaceChildren(...HAIR.map(([id, label]) => h(`button${draft.hairStyle === id ? '.on' : ''}`, { onclick: () => ((draft.hairStyle = id), drawHair(), refreshFace()) }, label)));
    drawHair();
    const hairColor = h('input', { type: 'color', value: '#1c1613', oninput: () => ((draft.hairColor = hairColor.value), refreshFace()) });
    const exag = h('input', { type: 'range', min: '0', max: '100', value: String(draft.exaggeration * 100), oninput: () => ((draft.exaggeration = Number(exag.value) / 100), refreshFace()) });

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
        preview.frame('face');
        preview.setSpin(0.3);
        // 카메라가 얼굴로 다가간 뒤에 목록용 그림을 찍는다
        save.disabled = true;
        setTimeout(() => {
          c.thumb = preview.snapshot(160);
          if (!saveCustom(c)) toast('저장 공간이 부족해 이 브라우저에 저장하지 못했습니다');
          done();
        }, 700);
      },
    }, '선수 등록');

    root.append(
      h('div.top', h('button.back', { onclick: done }, '‹'), h('h2', '내 선수 만들기')),
      viewer,
      h('div.field', h('label', '얼굴 사진'), photoRow, fileInput, photoHint),
      h('div.field', h('label', '캐리커처 과장'), exag),
      h('div.row2', h('div.field', h('label', '머리 모양'), hairSeg), h('div.field', h('label', '머리 색'), hairColor)),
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
      scanTicket++;
      for (const p of photos) URL.revokeObjectURL(p.url);
      preview.dispose();
    };
  });
}
