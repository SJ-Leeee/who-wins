import type { MoveId } from '../core/moves';
import type { Features } from '../face/features';

export type StatKey = 'stamina' | 'power' | 'attackSpeed' | 'toughness' | 'moveSpeed' | 'reach' | 'defense';
export type Stats = Record<StatKey, number>;
export type StyleId = 'infighter' | 'outboxer' | 'counter' | 'kickboxer';
export type HairStyle = 'short' | 'buzz' | 'long' | 'bald';
export type Beard = 'none' | 'stubble' | 'full' | 'mustache';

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
 * 얼굴: 사진이 아니라 특징값만 담는다. 1KB 남짓이라 그대로 저장·전송한다.
 * 사진을 올리면 특징을 재서 이 값을 채우고, 사진 자체는 버린다.
 */
export interface FaceData {
  /** 평균 얼굴과 다른 정도 (face/features.ts). 과장 전 값 */
  shape: Features;
  /** 세부 윤곽: 특징값으로 설명되지 않는 나머지 차이 (base64, 1.9KB). 사진에서 읽었을 때만 있다 */
  detail?: string;
  /** 캐리커처 과장 0~1 */
  exag: number;
  /** 눈썹 굵기 0~1 */
  brow: number;
  /** 입 벌림 0~1 (웃으면 이가 보인다) */
  mouth?: number;
  beard: Beard;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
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
  /** 얼굴 특징. 없으면 평균 얼굴 */
  face?: FaceData | null;
  custom?: boolean;
}
