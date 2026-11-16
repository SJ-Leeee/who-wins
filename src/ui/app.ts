// 화면 전환과 홈·선수 선택·PvP 대기실
import { loadRig, type Rig } from '../avatar/rig';
import { allCharacters, deleteCustom, ensureFace } from '../character/store';
import { STAT_KEYS, STAT_LABEL, type Character } from '../character/types';
import { MOVES } from '../core/moves';
import { makeFighter, STYLES } from '../core/sim';
import { botLink, cleanCode, hostRoom, joinRoom, type DuelLink } from '../net/room';
import { creatorScreen } from './creator';
import { h, toast } from './dom';
import { duelScreen } from './duel';
import { watchScreen } from './watch';

type Cleanup = (() => void) | void;
const app = document.getElementById('app')!;
let cleanup: Cleanup;

/** 화면을 바꾼다. render 가 돌려준 함수는 다음 화면으로 갈 때 불린다 (3D·연결 정리) */
export function show(render: (root: HTMLElement) => Cleanup, flush = false): void {
  cleanup?.();
  cleanup = undefined;
  const root = h('div.screen');
  if (flush) root.classList.add('flush');
  app.replaceChildren(root);
  cleanup = render(root);
}

export const thumbOf = (c: Character): string | null => c.thumb || (c.photo ? import.meta.env.BASE_URL + c.photo : null);

/** 경기 전 준비: 몸 모델·동작과 두 선수 얼굴을 불러온다. 진행 상황을 화면에 보여준다 */
export async function prepare(root: HTMLElement, chars: Character[]): Promise<{ rig: Rig; chars: Character[] }> {
  const bar = h('i');
  const text = h('span', '선수 불러오는 중...');
  const overlay = h('div.overlay', h('div', text, h('div.bar', bar)));
  root.append(overlay);
  try {
    const rigJob = loadRig((done, total) => (bar.style.width = `${(done / total) * 80}%`));
    const ready: Character[] = [];
    for (const c of chars) {
      if (!c.face && c.photo) text.textContent = `${c.name} 얼굴 만드는 중...`;
      ready.push(await ensureFace(c));
    }
    text.textContent = '선수 불러오는 중...';
    const rig = await rigJob;
    bar.style.width = '100%';
    return { rig, chars: ready };
  } finally {
    overlay.remove();
  }
}

// ---------- 홈 ----------
export function homeScreen(): void {
  show((root) => {
    const mode = (title: string, desc: string, go: () => void, primary = false) => h(`button.mode${primary ? '.primary' : ''}`, { onclick: go }, h('b', title), h('span', desc));
    root.append(
      h('div.hero', h('h1', '그래서', h('br'), h('em', '누가 이김?')), h('p.hint', '종목 불문, 맨손으로 붙으면 누가 이기는지. 말싸움 대신 경기로 끝냅니다.')),
      h(
        'div.modes',
        mode('결과 보기', '두 선수를 고르면 100판을 돌리고 대표 한 판을 보여줍니다', () => selectScreen('watch'), true),
        mode('PvP 대전', '친구와 1:1. 매 라운드 동시에 행동을 고르는 심리전', () => selectScreen('pvp'), true),
        mode('내 선수 만들기', '내 사진 몇 장으로 얼굴을 만들어 링에 올립니다', () => creatorScreen(() => homeScreen())),
      ),
      h('p.hint', '실존 인물의 수치는 재미로 만든 추정치입니다.'),
    );
  });
}

// ---------- 선수 선택 ----------
function detail(c: Character): HTMLElement {
  const f = makeFighter(c);
  return h(
    'div.detail',
    h('div', h('b', c.name), ` · ${c.heightCm}cm / ${c.weightKg}kg · ${STYLES[f.style].label} · 주특기 ${MOVES[f.special].label}`),
    ...STAT_KEYS.map((k) => h('div.statrow', h('span', STAT_LABEL[k]), h('div.meter', h('i', { style: { width: `${c.stats[k] * 10}%` } })), h('span', String(c.stats[k])))),
    c.ability ? h('div', h('b', c.ability.name), ` — ${c.ability.description}`) : null,
  );
}

export function selectScreen(mode: 'watch' | 'pvp', joinCode?: string): void {
  show((root) => {
    const picked: (Character | null)[] = mode === 'watch' ? [null, null] : [null];
    let active = 0;
    let shown: Character | null = null;
    const grid = h('div.roster');
    const info = h('div');
    const bar = h('div.vsbar');
    const go = h('button.btn', { disabled: true }, mode === 'watch' ? '경기 시작' : '이 선수로 대전');

    const draw = () => {
      const list = allCharacters();
      grid.replaceChildren(
        ...list.map((c) => {
          const src = thumbOf(c);
          const card = h(
            `div.card${picked.includes(c) || picked.some((p) => p?.id === c.id) ? '.on' : ''}`,
            {
              onclick: () => {
                picked[active] = c;
                shown = c;
                if (mode === 'watch') active = picked[0] && !picked[1] ? 1 : picked[1] && !picked[0] ? 0 : active;
                draw();
              },
            },
            src ? h('img', { src, alt: '' }) : h('div.noface', '?'),
            h('b', c.name),
            h('small', `${c.heightCm}cm · ${c.weightKg}kg`),
          );
          if (c.custom) {
            card.append(
              h('button.del', {
                title: '삭제',
                onclick: (e: Event) => {
                  e.stopPropagation();
                  if (!confirm(`${c.name} 선수를 지울까요?`)) return;
                  deleteCustom(c.id);
                  for (let i = 0; i < picked.length; i++) if (picked[i]?.id === c.id) picked[i] = null;
                  if (shown?.id === c.id) shown = null;
                  draw();
                },
              }, '✕'),
            );
          }
          return card;
        }),
        h('div.card.add', { onclick: () => creatorScreen(() => selectScreen(mode, joinCode)) }, '+ 내 선수 만들기'),
      );
      info.replaceChildren(shown ? detail(shown) : h('p.hint', mode === 'watch' ? '붙여 볼 두 선수를 고르세요. 같은 선수끼리도 됩니다.' : '대전에 나갈 선수를 고르세요.'));
      if (mode === 'watch') {
        const slot = (i: number) => h(`div.slot${i === 1 ? '.r' : ''}${active === i ? '.on' : ''}`, { onclick: () => ((active = i), draw()) }, picked[i]?.name || (i === 0 ? '선수 1' : '선수 2'));
        bar.replaceChildren(slot(0), h('i', 'VS'), slot(1));
      }
      go.disabled = picked.some((p) => !p);
    };
    go.onclick = () => {
      if (mode === 'watch') watchScreen(picked[0]!, picked[1]!);
      else if (joinCode) connectScreen(picked[0]!, { join: joinCode });
      else lobbyScreen(picked[0]!);
    };
    root.append(
      h('div.top', h('button.back', { onclick: homeScreen }, '‹'), h('h2', mode === 'watch' ? '누구와 누구?' : joinCode ? `방 ${joinCode} 참가 — 선수 선택` : '내 선수 선택')),
      grid,
      info,
      ...(mode === 'watch' ? [bar] : []),
      go,
    );
    draw();
  });
}

// ---------- PvP 대기실 ----------
function lobbyScreen(mine: Character): void {
  show((root) => {
    const code = h('input.codein', { type: 'text', maxLength: 5, placeholder: '코드', autocapitalize: 'characters', autocomplete: 'off' });
    root.append(
      h('div.top', h('button.back', { onclick: () => selectScreen('pvp') }, '‹'), h('h2', `PvP — ${mine.name}`)),
      h(
        'div.lobby',
        h('button.btn', { onclick: () => connectScreen(mine, { host: true }) }, '방 만들기 (친구 초대)'),
        h('div.field', h('label', '친구가 만든 방에 들어가기'), code, h('button.btn.ghost', { onclick: () => (cleanCode(code.value).length === 5 ? connectScreen(mine, { join: cleanCode(code.value) }) : toast('코드 5자리를 입력해 주세요')) }, '코드로 참가')),
        h('button.btn.ghost', { onclick: () => connectScreen(mine, { bot: true }) }, 'CPU와 연습'),
        h('p.hint', '매 라운드 15초 안에 잽·강타·가드·회피 중 하나를 고릅니다. 두 사람의 선택이 동시에 공개되고, 상성과 스탯으로 결과가 납니다. 상대가 뭘 낼지 읽는 쪽이 이깁니다.'),
      ),
    );
  });
}

function connectScreen(mine: Character, how: { host?: boolean; join?: string; bot?: boolean }): void {
  show((root) => {
    let cancelled = false;
    let cancelRoom = () => {};
    const status = h('p.hint', '연결하는 중...');
    const body = h('div.lobby', status);
    root.append(h('div.top', h('button.back', { onclick: () => lobbyScreen(mine) }, '‹'), h('h2', 'PvP')), body);
    const start = (link: DuelLink) => {
      if (cancelled) return link.close();
      cancelRoom = () => {};
      duelScreen(mine, link, () => lobbyScreen(mine));
    };
    const failed = (e: Error) => {
      if (cancelled) return;
      status.className = 'error';
      status.textContent = e.message;
      body.append(h('button.btn.ghost', { onclick: () => lobbyScreen(mine) }, '돌아가기'));
    };
    (async () => {
      const me = await ensureFace(mine);
      if (how.bot) {
        const others = allCharacters().filter((c) => c.id !== mine.id);
        return start(botLink(others[Math.floor(Math.random() * others.length)]));
      }
      if (how.join) return start(await joinRoom(how.join, me));
      const room = await hostRoom(me);
      cancelRoom = room.cancel;
      if (cancelled) return room.cancel();
      const url = `${location.origin}${location.pathname}#/join/${room.code}`;
      status.textContent = '친구에게 코드나 링크를 보내세요. 들어오면 바로 시작합니다.';
      body.append(
        h('div.code', room.code),
        h('button.btn', {
          onclick: async () => {
            try {
              if (navigator.share) await navigator.share({ title: '그래서 누가 이김?', text: `한판 붙자. 방 코드 ${room.code}`, url });
              else {
                await navigator.clipboard.writeText(url);
                toast('초대 링크를 복사했습니다');
              }
            } catch {
              /* 공유 창을 닫은 경우 */
            }
          },
        }, '초대 링크 보내기'),
        h('p.hint', '상대를 기다리는 중...'),
      );
      start(await room.link);
    })().catch(failed);
    return () => {
      cancelled = true;
      cancelRoom();
    };
  });
}

export function boot(): void {
  const join = location.hash.match(/^#\/join\/([A-Za-z0-9]{5})/);
  if (join) {
    history.replaceState(null, '', location.pathname);
    selectScreen('pvp', cleanCode(join[1]));
  } else homeScreen();
}
