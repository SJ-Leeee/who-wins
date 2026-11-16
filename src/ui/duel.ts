// PvP 대전 화면: 3D 무대 + 아래 조작판. 라운드마다 행동을 고르고, 공개된 결과를 무대가 재생한다.
import type { Character } from '../character/types';
import { ACTION_INFO, canUse, DUEL_ACTIONS, DUEL_MAX_ROUNDS, FOCUS_MAX, initialDuel, resolveRound, type DuelAction, type DuelState } from '../core/duel';
import { makeRng } from '../core/rng';
import { makeFighter, type Exchange } from '../core/sim';
import { createStage, StageClosed, type Stage } from '../fight/stage';
import type { DuelLink } from '../net/room';
import { prepare, show } from './app';
import { h } from './dom';

const CHOOSE_SECONDS = 15;

export function duelScreen(mine: Character, link: DuelLink, leave: () => void): void {
  show((root) => {
    let stage: Stage | null = null;
    let closed = false;
    let gone = false;
    const me = link.me;
    const holder = h('div');
    holder.style.setProperty('--caption-bottom', '215px');
    holder.style.setProperty('--banner-bottom', '150px');
    root.append(holder);
    // 화면 왼쪽이 방장(0), 오른쪽이 참가자(1). 체력바·기력바 모두 같은 순서
    const ordered = (chars: Character[]) => (me === 0 ? [chars[0], chars[1]] : [chars[1], chars[0]]) as [Character, Character];

    // ---------- 조작판 ----------
    const sp = [h('i'), h('i')];
    const pips = [h('span.pips'), h('span.pips')];
    const status = h('div.status');
    const timerBar = h('i');
    const tip = h('div.tip');
    const buttons = {} as Record<DuelAction, HTMLButtonElement>;
    const actions = h('div.actions');
    let choose: ((a: DuelAction) => void) | null = null;
    for (const a of DUEL_ACTIONS) {
      const info = ACTION_INFO[a];
      buttons[a] = h(`button${a === 'special' ? '.special' : ''}`, { disabled: true, onclick: () => choose?.(a), onpointerenter: () => (tip.textContent = info.hint) }, h('b', info.label), h('small', info.cost ? `기력 ${info.cost}` : '회복'));
      actions.append(buttons[a]);
    }
    const pad = h(
      'div.pad',
      h('div.gauges', h('div.g', h('div', '투지 ', pips[0], ' · 기력'), h('div.sp', sp[0])), h('div.g.r', h('div', '기력 · ', pips[1], ' 투지'), h('div.sp', sp[1]))),
      status,
      h('div.timer', timerBar),
      actions,
      tip,
    );
    pad.hidden = true;
    root.append(pad, h('button.floatbtn.left', { onclick: leave }, '‹ 나가기'));

    const drawGauges = (st: DuelState) => {
      for (const i of [0, 1]) {
        sp[i].style.width = st.sp[i] + '%';
        pips[i].textContent = '●'.repeat(st.focus[i]) + '○'.repeat(FOCUS_MAX - st.focus[i]);
      }
    };

    /** 내 선택을 받는다. 시간이 다 되면 가드 */
    const askAction = (st: DuelState) =>
      new Promise<DuelAction>((resolve) => {
        const started = performance.now();
        let raf = 0;
        const done = (a: DuelAction) => {
          cancelAnimationFrame(raf);
          choose = null;
          for (const k of DUEL_ACTIONS) {
            buttons[k].disabled = true;
            buttons[k].classList.toggle('on', k === a);
          }
          timerBar.style.width = '0%';
          resolve(a);
        };
        for (const k of DUEL_ACTIONS) {
          buttons[k].classList.remove('on');
          buttons[k].disabled = !canUse(st, me, k);
        }
        const low = st.sp[me] < ACTION_INFO.jab.cost;
        status.textContent = low ? '기력이 바닥입니다. 가드로 회복하세요' : '행동을 고르세요';
        tip.textContent = canUse(st, me, 'special') ? '투지가 가득 찼습니다. 주특기를 쓸 수 있습니다' : '';
        choose = done;
        const tick = () => {
          const left = 1 - (performance.now() - started) / (CHOOSE_SECONDS * 1000);
          timerBar.style.width = Math.max(0, left) * 100 + '%';
          if (left <= 0) return done('guard');
          raf = requestAnimationFrame(tick);
        };
        tick();
      });

    const finish = (title: string, text: string, again: (() => void) | null) => {
      pad.hidden = true;
      root.querySelector('.verdict')?.remove();
      root.append(h('div.verdict', h('h3', title), h('p', text), h('div.btns', again ? h('button.btn', { onclick: again }, '한 판 더') : h('span'), h('button.btn.ghost', { onclick: leave }, '나가기'))));
    };

    link.onClose(() => {
      gone = true;
      if (closed) return;
      choose = null;
      finish('상대가 나갔습니다', '연결이 끊겼습니다.', null);
    });

    async function match(rig: Parameters<typeof createStage>[1], chars: [Character, Character]) {
      root.querySelector('.verdict')?.remove();
      stage?.dispose();
      const s = (stage = createStage(holder, rig, chars));
      const fighters = [makeFighter(chars[0]), makeFighter(chars[1])] as [ReturnType<typeof makeFighter>, ReturnType<typeof makeFighter>];
      let st = initialDuel();
      let last: Exchange | null = null;
      drawGauges(st);
      pad.hidden = true;
      await s.intro();
      pad.hidden = false;
      while (!st.over) {
        s.setRound(`ROUND ${st.round + 1} / ${DUEL_MAX_ROUNDS}`);
        let theirReady = false;
        link.onOpponentReady(() => {
          theirReady = true;
          if (choose) tip.textContent = '상대는 선택을 마쳤습니다';
        });
        const wander = s.explore(60).catch(() => {});
        void wander;
        const mineAction = await askAction(st);
        status.textContent = theirReady ? '공개!' : '상대의 선택을 기다리는 중...';
        const input = await link.playRound(st, mineAction);
        const r = resolveRound(st, fighters, input.actions, makeRng(input.seed));
        const label = (i: number) => `${chars[i].name} ${ACTION_INFO[input.actions[i]].label}`;
        status.textContent = `${label(0)}  vs  ${label(1)}`;
        tip.textContent = r.notes.join(' · ');
        if (!r.exchanges.length) {
          s.caption('서로 지켜봅니다');
          await s.explore(1.1);
        }
        for (const ex of r.exchanges) {
          last = ex;
          if (await s.playExchange(ex)) break;
        }
        st = r.state;
        s.setHp(st.hp);
        drawGauges(st);
        if (!st.over) await s.explore(0.5);
      }
      pad.hidden = true;
      const over = st.over;
      if (over.method === 'KO' && last) await s.finishKO(over.winner, last);
      else await s.finishDecision(over.winner);
      const won = over.winner === me;
      finish(won ? '승리' : '패배', `${st.round}라운드 ${over.method}. ${chars[over.winner].name} 승 (남은 체력 ${st.hp[0]} : ${st.hp[1]})`, gone ? null : () => void play(rig, chars));
    }

    const play = (rig: Parameters<typeof createStage>[1], chars: [Character, Character]) =>
      match(rig, chars).catch((e) => {
        if (e instanceof StageClosed || closed) return;
        if (!gone) finish('경기 중단', e.message || '알 수 없는 오류', null);
      });

    prepare(root, [mine, link.opponent])
      .then(({ rig, chars }) => {
        if (!closed) void play(rig, ordered(chars));
      })
      .catch((e) => {
        if (!closed) finish('불러오지 못했습니다', e.message, null);
      });

    return () => {
      closed = true;
      stage?.dispose();
      link.close();
    };
  }, true);
}
