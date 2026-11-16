import type { MoveId } from '../core/moves';

export type StatKey = 'stamina' | 'power' | 'attackSpeed' | 'toughness' | 'moveSpeed' | 'reach' | 'defense';
export type Stats = Record<StatKey, number>;
export type StyleId = 'infighter' | 'outboxer' | 'counter' | 'kickboxer';
export type HairStyle = 'short' | 'bald' | 'long';

export const STAT_KEYS: StatKey[] = ['power', 'attackSpeed', 'toughness', 'defense', 'moveSpeed', 'reach', 'stamina'];
export const STAT_LABEL: Record<StatKey, string> = {
  stamina: '체력',
  power: '파워',
  attackSpeed: '공격 속도',
  toughness: '맷집',
  moveSpeed: '이동 속도',
  reach: '사거리',
  defense: '방어',
};
/** 프리셋 선수 전원의 스탯 합. 직접 만든 선수도 같은 합을 나눠 쓴다 (PvP 공정성) */
export const STAT_BUDGET = 49;

/**
 * 사진에서 만든 얼굴. 전부 문자열이라 그대로 저장·전송할 수 있다.
 * verts: 얼굴 정점 468개 (canonical 좌표, cm × 1000 을 Int16 → base64)
 * tex: 펼친 얼굴 텍스처 (JPEG data URL)
 */
export interface FaceData {
  verts: string;
  tex: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  /** 사용한 사진 장수 (정면 1 + 추가 각도) */
  views: number;
}

export interface Ability {
  id: string;
  name: string;
  description: string;
}

export interface Character {
  id: string;
  name: string;
  stats: Stats;
  heightCm: number;
  weightKg: number;
  reachCm?: number;
  color: string;
  stance?: 'orthodox' | 'southpaw';
  style?: StyleId;
  signatureMove?: MoveId;
  ability?: Ability | null;
  /** 완성된 얼굴. 없으면 photo 로 처음 쓸 때 만든다 */
  face?: FaceData | null;
  /** 프리셋용: 사진에서 얼굴을 만들 때 쓸 머리 모양·색 (사진이 얼굴만 잘려 있어 자동으로 못 뽑는다) */
  hair?: { style: HairStyle; color: string };
  /** 프리셋용: 얼굴을 만들 정면 사진 주소 */
  photo?: string;
  /** 목록에 보여줄 작은 얼굴 그림 (data URL) */
  thumb?: string;
  custom?: boolean;
}
