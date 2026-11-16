// 기술 정의 (승패 계산용). 화면용 정보(애니메이션 클립, 닿는 부위)는 avatar/rig.ts 의 MOVE_ANIM.
export type MoveId = 'jab' | 'cross' | 'hook' | 'upper' | 'body' | 'kick' | 'round';

export interface MoveDef {
  label: string;
  dmg: number;
  target: 'head' | 'body';
  heavy?: boolean;
}

export const MOVES: Record<MoveId, MoveDef> = {
  jab: { label: '잽', dmg: 5, target: 'head' },
  cross: { label: '크로스', dmg: 8, target: 'head' },
  hook: { label: '훅', dmg: 11, target: 'head', heavy: true },
  upper: { label: '어퍼컷', dmg: 12, target: 'head', heavy: true },
  body: { label: '바디샷', dmg: 7, target: 'body' },
  kick: { label: '미들킥', dmg: 14, target: 'body', heavy: true },
  round: { label: '돌려차기', dmg: 15, target: 'head', heavy: true },
};

export const MOVE_IDS = Object.keys(MOVES) as MoveId[];
