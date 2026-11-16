// PvP 연결. 서버 없이 두 브라우저가 직접 연결한다 (WebRTC, PeerJS 의 공개 중계 서버는 연결을 맺어 주는 데만 쓴다).
// 동시 선택이 공정하도록 "봉인 → 공개" 순서를 쓴다: 먼저 내 선택의 해시만 보내고, 양쪽 해시가 모인 뒤에 실제 선택을 공개한다.
// 상대 선택을 보고 나서 내 선택을 바꿀 수 없다. 난수 시드는 양쪽이 낸 값을 합쳐 만들어 어느 한쪽이 정할 수 없다.
import Peer, { type DataConnection } from 'peerjs';
import { PRESETS } from '../character/presets';
import { STAT_BUDGET, STAT_KEYS, type Character, type FaceData, type Stats } from '../character/types';
import { botAction, DUEL_ACTIONS, type DuelAction, type DuelState } from '../core/duel';
import { MOVES } from '../core/moves';
import { hashSeed, makeRng } from '../core/rng';

export interface RoundInput {
  /** [방장, 참가자] 순서 */
  actions: [DuelAction, DuelAction];
  seed: number;
}

export interface DuelLink {
  /** 내 자리. 방장이 0 */
  me: 0 | 1;
  opponent: Character;
  /** 이번 라운드 내 선택을 내고, 양쪽 선택이 공개되면 돌려준다 */
  playRound(state: DuelState, action: DuelAction): Promise<RoundInput>;
  /** 상대가 선택을 마쳤을 때 */
  onOpponentReady(cb: () => void): void;
  /** 상대가 나갔을 때 */
  onClose(cb: () => void): void;
  close(): void;
}

const ID_PREFIX = 'whowins-v1-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (v) => CODE_CHARS[v % CODE_CHARS.length]).join('');
export const cleanCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

// ---------- 상대가 보낸 선수 검증 (남의 브라우저에서 온 값은 믿지 않는다) ----------
const ABILITIES = new Map(PRESETS.map((p) => [p.ability!.id, p.ability!]));
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);
const COLOR = /^#[0-9a-fA-F]{6}$/;

function cleanFace(f: any): FaceData | null {
  if (!f || typeof f !== 'object') return null;
  if (!isStr(f.verts, 6000) || !isStr(f.tex, 400_000) || !f.tex.startsWith('data:image/')) return null;
  return {
    verts: f.verts,
    tex: f.tex,
    skin: COLOR.test(f.skin) ? f.skin : '#c9a184',
    hair: COLOR.test(f.hair) ? f.hair : '#1c1613',
    hairStyle: ['short', 'bald', 'long'].includes(f.hairStyle) ? f.hairStyle : 'short',
    views: num(f.views, 1, 9, 1),
  };
}

export function cleanCharacter(c: any): Character | null {
  if (!c || typeof c !== 'object' || !c.stats) return null;
  const stats = {} as Stats;
  let sum = 0;
  for (const k of STAT_KEYS) {
    stats[k] = Math.round(num(c.stats[k], 1, 10, 5));
    sum += stats[k];
  }
  // 스탯 합이 한도를 넘으면 높은 것부터 깎는다
  while (sum > STAT_BUDGET) {
    const top = STAT_KEYS.reduce((a, b) => (stats[b] > stats[a] ? b : a));
    stats[top]--;
    sum--;
  }
  const ability = c.ability && ABILITIES.get(c.ability.id);
  return {
    id: isStr(c.id, 40) ? c.id : 'guest',
    name: isStr(c.name, 12) && c.name.trim() ? c.name.trim() : '도전자',
    stats,
    heightCm: Math.round(num(c.heightCm, 140, 225, 175)),
    weightKg: Math.round(num(c.weightKg, 40, 150, 70)),
    color: COLOR.test(c.color) ? c.color : '#0a84ff',
    stance: c.stance === 'southpaw' ? 'southpaw' : 'orthodox',
    signatureMove: c.signatureMove in MOVES ? c.signatureMove : undefined,
    ability: ability || null,
    face: cleanFace(c.face),
    thumb: isStr(c.thumb, 60_000) && c.thumb.startsWith('data:image/') ? c.thumb : undefined,
    custom: true,
  };
}

// ---------- 봉인 → 공개 ----------
async function sha(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
const sealText = (round: number, action: string, nonce: string) => `${round}|${action}|${nonce}`;

interface RoundSlot {
  theirCommit?: string;
  theirReveal?: { action: DuelAction; nonce: string };
  wake?: () => void;
}

function linkOver(conn: DataConnection, me: 0 | 1, opponent: Character, peer: Peer): DuelLink {
  const rounds = new Map<number, RoundSlot>();
  const slot = (r: number) => rounds.get(r) ?? (rounds.set(r, {}), rounds.get(r)!);
  let readyCb = () => {};
  let closeCb = () => {};
  let closed = false;
  let fail: ((e: Error) => void) | null = null;
  const shut = () => {
    if (closed) return;
    closed = true;
    fail?.(new Error('상대와 연결이 끊겼습니다'));
    closeCb();
  };
  conn.on('data', (raw) => {
    const m = raw as any;
    if (!m || typeof m.round !== 'number') return;
    const s = slot(m.round);
    if (m.t === 'commit' && isStr(m.hash, 64) && !s.theirCommit) {
      s.theirCommit = m.hash;
      readyCb();
    } else if (m.t === 'reveal' && DUEL_ACTIONS.includes(m.action) && isStr(m.nonce, 64) && !s.theirReveal) {
      s.theirReveal = { action: m.action, nonce: m.nonce };
    }
    s.wake?.();
  });
  conn.on('close', shut);
  conn.on('error', shut);
  peer.on('disconnected', () => !closed && peer.reconnect());

  return {
    me,
    opponent,
    async playRound(state, action) {
      const round = state.round;
      const s = slot(round);
      const nonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      const until = (ok: () => boolean) =>
        new Promise<void>((resolve, reject) => {
          if (closed) return reject(new Error('상대와 연결이 끊겼습니다'));
          fail = reject;
          const check = () => ok() && (resolve(), (s.wake = undefined));
          s.wake = check;
          check();
        });
      conn.send({ t: 'commit', round, hash: await sha(sealText(round, action, nonce)) });
      await until(() => !!s.theirCommit);
      conn.send({ t: 'reveal', round, action, nonce });
      await until(() => !!s.theirReveal);
      const theirs = s.theirReveal!;
      if ((await sha(sealText(round, theirs.action, theirs.nonce))) !== s.theirCommit) throw new Error('상대의 선택이 봉인한 값과 다릅니다. 경기를 중단합니다');
      rounds.delete(round);
      const mine = { action, nonce };
      const host = me === 0 ? mine : theirs;
      const guest = me === 0 ? theirs : mine;
      return { actions: [host.action, guest.action], seed: hashSeed(`${host.nonce}|${guest.nonce}|${round}`) };
    },
    onOpponentReady(cb) {
      readyCb = cb;
    },
    onClose(cb) {
      closeCb = cb;
      if (closed) cb();
    },
    close() {
      closed = true;
      conn.close();
      peer.destroy();
    },
  };
}

function exchangeHello(conn: DataConnection, mine: Character): Promise<Character> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('상대 응답이 없습니다')), 20000);
    const onData = (raw: unknown) => {
      const m = raw as any;
      if (m?.t !== 'hello') return;
      clearTimeout(timer);
      conn.off('data', onData);
      const c = cleanCharacter(m.character);
      c ? resolve(c) : reject(new Error('상대 선수 정보를 읽지 못했습니다'));
    };
    conn.on('data', onData);
    conn.on('close', () => reject(new Error('상대가 나갔습니다')));
    const { photo, ...rest } = mine;
    void photo;
    const send = () => conn.send({ t: 'hello', character: rest });
    conn.open ? send() : conn.on('open', send);
  });
}

export interface HostedRoom {
  code: string;
  /** 상대가 들어오면 */
  link: Promise<DuelLink>;
  cancel(): void;
}

/** 방을 만든다. 코드를 받은 사람이 들어오면 link 가 끝난다 */
export function hostRoom(mine: Character): Promise<HostedRoom> {
  return new Promise((resolve, reject) => {
    const code = makeCode();
    const peer = new Peer(ID_PREFIX + code);
    let cancelLink: (e: Error) => void = () => {};
    const link = new Promise<DuelLink>((res, rej) => {
      cancelLink = rej;
      peer.on('connection', (conn) => {
        exchangeHello(conn, mine).then((opp) => res(linkOver(conn, 0, opp, peer)), rej);
      });
    });
    link.catch(() => {});
    peer.on('open', () =>
      resolve({
        code,
        link,
        cancel() {
          cancelLink(new Error('취소됨'));
          peer.destroy();
        },
      }),
    );
    peer.on('error', (e) => {
      reject(new Error('방을 만들지 못했습니다 (' + e.type + ')'));
      cancelLink(new Error('연결 오류: ' + e.type));
    });
  });
}

export function joinRoom(code: string, mine: Character): Promise<DuelLink> {
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    const bail = (msg: string) => {
      peer.destroy();
      reject(new Error(msg));
    };
    peer.on('open', () => {
      const conn = peer.connect(ID_PREFIX + cleanCode(code), { reliable: true });
      exchangeHello(conn, mine).then((opp) => resolve(linkOver(conn, 1, opp, peer)), (e) => bail(e.message));
    });
    peer.on('error', (e) => bail(e.type === 'peer-unavailable' ? '그 코드의 방이 없습니다. 코드를 다시 확인해 주세요' : '연결하지 못했습니다 (' + e.type + ')'));
  });
}

/** 혼자 연습: 상대는 CPU. 네트워크를 쓰지 않는다 */
export function botLink(opponent: Character): DuelLink {
  const rng = makeRng((Math.random() * 2 ** 31) | 0);
  let ready = () => {};
  return {
    me: 0,
    opponent,
    async playRound(state, action) {
      const theirs = botAction(state, 1, rng);
      return { actions: [action, theirs], seed: (rng() * 2 ** 31) | 0 };
    },
    onOpponentReady(cb) {
      ready = cb;
      void ready;
    },
    onClose() {},
    close() {},
  };
}
