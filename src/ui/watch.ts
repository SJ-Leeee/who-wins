// 관전 모드: 100판을 계산해 승률을 내고, 대표 한 판을 3D로 보여준 뒤 판결을 띄운다.
import type { Character } from '../character/types';
import { MOVES } from '../core/moves';
import { makeFighter, simulateMatch, type MatchResult } from '../core/sim';
import { createStage, StageClosed, type Stage } from '../fight/stage';
import { homeScreen, prepare, selectScreen, show } from './app';
import { h, toast } from './dom';

function verdictText(match: MatchResult, names: [string, string]): string {
  const { fight, wins, favorite } = match;
  const last = fight.exchanges[fight.exchanges.length - 1];
  const strike = last.strikes[last.strikes.length - 1];
  const how = strike.specialKO ? `주특기 ${MOVES[strike.move].label} 한 방으로 끝냈습니다.` : `${last.counter ? '카운터 ' : ''}${MOVES[strike.move].label}으로 마무리했습니다.`;
  const odds = favorite === null ? `100판을 돌리면 ${wins[0]} 대 ${wins[1]}, 할 때마다 달라지는 접전입니다.` : `100판을 돌리면 ${names[favorite]} 쪽이 ${wins[favorite]}번 이깁니다.`;
  return `${fight.exchanges.length}번의 공방 끝에 ${names[fight.winner]}, ${how} ${odds}`;
}

export function watchScreen(a: Character, b: Character): void {
  show((root) => {
    let stage: Stage | null = null;
    let closed = false;
    const holder = h('div');
    root.append(holder);

    const verdict = (match: MatchResult, chars: Character[]) => {
      root.querySelector('.skip')?.remove();
      root.querySelector('.verdict')?.remove();
      const names: [string, string] = [chars[0].name, chars[1].name];
      const text = verdictText(match, names);
      root.append(
        h(
          'div.verdict',
          h('h3', `${names[match.fight.winner]} 승`),
          h('div.rate', h('div', { style: { flex: String(Math.max(1, match.wins[0])), background: chars[0].color } }, `${match.wins[0]}`), h('div', { style: { flex: String(Math.max(1, match.wins[1])), background: chars[1].color } }, `${match.wins[1]}`)),
          h('p', text),
          h(
            'div.btns',
            h('button.btn.ghost', { onclick: () => run(match, chars) }, '다시 보기'),
            h('button.btn.ghost', {
              onclick: async () => {
                const shareText = `[그래서 누가 이김?] ${names[0]} vs ${names[1]} → ${names[match.fight.winner]} 승. ${text}`;
                try {
                  if (navigator.share) await navigator.share({ text: shareText, url: location.origin + location.pathname });
                  else {
                    await navigator.clipboard.writeText(shareText);
                    toast('판결을 복사했습니다');
                  }
                } catch {
                  /* 공유 창을 닫은 경우 */
                }
              },
            }, '판결 보내기'),
          ),
          h('button.btn', { onclick: () => selectScreen('watch') }, '다른 대진'),
        ),
      );
    };

    let rigRef: Awaited<ReturnType<typeof prepare>>['rig'];
    const run = (match: MatchResult, chars: Character[]) => {
      stage?.dispose();
      root.querySelector('.verdict')?.remove();
      root.querySelector('.skip')?.remove();
      const s = (stage = createStage(holder, rigRef, [chars[0], chars[1]]));
      root.append(h('button.floatbtn.skip', { onclick: () => (s.dispose(), verdictOnly()) }, '건너뛰기 ›'));
      const verdictOnly = () => {
        // 건너뛰면 무대 없이 판결만. 다시 보기를 누르면 처음부터 재생한다
        stage = null;
        verdict(match, chars);
      };
      s.runFight(match.fight, { wins: match.wins }).then(
        () => verdict(match, chars),
        (e) => {
          if (!(e instanceof StageClosed)) throw e;
        },
      );
    };

    prepare(root, [a, b])
      .then(({ rig, chars }) => {
        if (closed) return;
        rigRef = rig;
        const match = simulateMatch(makeFighter(chars[0]), makeFighter(chars[1]));
        run(match, chars);
      })
      .catch((e) => {
        if (closed) return;
        root.append(h('div.overlay', h('div', h('p.error', '불러오지 못했습니다: ' + e.message), h('button.btn.ghost', { onclick: homeScreen }, '처음으로'))));
      });
    root.append(h('button.floatbtn.left', { onclick: () => selectScreen('watch') }, '‹ 나가기'));
    return () => {
      closed = true;
      stage?.dispose();
    };
  }, true);
}
