// 프리셋 선수. 스탯·특수능력은 해커톤 기획팀의 characters.json 그대로 (스탯 합은 모두 49).
// 수치는 재미용 설정이다. 얼굴은 photo 로 처음 쓸 때 만든다 (character/store.ts 의 ensureFace).
import type { Character } from './types';

export const PRESETS: Character[] = [
  {
    "id": "ace",
    "name": "이도류 에이스",
    "stats": {
      "stamina": 7,
      "power": 9,
      "attackSpeed": 5,
      "toughness": 7,
      "moveSpeed": 6,
      "reach": 10,
      "defense": 5
    },
    "heightCm": 193,
    "weightKg": 95.3,
    "color": "#3b82f6",
    "stance": "orthodox",
    "signatureMove": "cross",
    "ability": {
      "id": "windup",
      "name": "와인드업",
      "description": "맨손 공격의 준비 시간이 30% 증가하는 대신 피해량이 35% 증가한다."
    },
    "hair": { "style": "short", "color": "#2a1d16" },
    "photo": "faces/ace.png"
  },
  {
    "id": "heavy",
    "name": "헤비급 괴수",
    "stats": {
      "stamina": 5,
      "power": 10,
      "attackSpeed": 6,
      "toughness": 10,
      "moveSpeed": 5,
      "reach": 5,
      "defense": 8
    },
    "heightCm": 193,
    "weightKg": 116.6,
    "color": "#ef4444",
    "stance": "orthodox",
    "signatureMove": "upper",
    "ability": {
      "id": "guard_break",
      "name": "가드 파괴",
      "description": "상대 가드의 피해 경감률을 40% 무시한다. 경감률이 50%라면 30%로 적용한다."
    },
    "hair": { "style": "short", "color": "#141110" },
    "photo": "faces/heavy.png"
  },
  {
    "id": "winger",
    "name": "총알 윙어",
    "stats": {
      "stamina": 9,
      "power": 6,
      "attackSpeed": 9,
      "toughness": 5,
      "moveSpeed": 10,
      "reach": 5,
      "defense": 5
    },
    "heightCm": 183,
    "weightKg": 78,
    "color": "#f5f5f5",
    "stance": "orthodox",
    "signatureMove": "round",
    "ability": {
      "id": "breakthrough",
      "name": "돌파 공격",
      "description": "상대를 향해 0.8초 이상 연속 전진한 직후 시작하는 공격의 피해량이 20% 증가한다. 재사용 대기시간은 4초다."
    },
    "hair": { "style": "short", "color": "#17120f" },
    "photo": "faces/winger.png"
  },
  {
    "id": "spiker",
    "name": "강스파이커",
    "stats": {
      "stamina": 8,
      "power": 7,
      "attackSpeed": 8,
      "toughness": 6,
      "moveSpeed": 6,
      "reach": 8,
      "defense": 6
    },
    "heightCm": 192,
    "weightKg": 73,
    "color": "#ec4899",
    "stance": "orthodox",
    "signatureMove": "hook",
    "ability": {
      "id": "block_counter",
      "name": "블로킹 후 반격",
      "description": "가드 성공 후 1초 이내에 시작하는 다음 공격의 준비 시간이 30% 감소한다. 재사용 대기시간은 3초다."
    },
    "hair": { "style": "long", "color": "#1b1512" },
    "photo": "faces/spiker.png"
  },
  {
    "id": "tower",
    "name": "골밑 거인",
    "stats": {
      "stamina": 5,
      "power": 8,
      "attackSpeed": 3,
      "toughness": 9,
      "moveSpeed": 4,
      "reach": 10,
      "defense": 10
    },
    "heightCm": 221,
    "weightKg": 138.3,
    "color": "#f59e0b",
    "stance": "orthodox",
    "signatureMove": "jab",
    "ability": {
      "id": "keep_out",
      "name": "접근 저지",
      "description": "공격 적중 시 밀어내는 힘이 50% 증가한다."
    },
    "hair": { "style": "short", "color": "#15110f" },
    "photo": "faces/tower.png"
  },
  {
    "id": "swimmer",
    "name": "철인 수영왕",
    "stats": {
      "stamina": 10,
      "power": 6,
      "attackSpeed": 7,
      "toughness": 7,
      "moveSpeed": 7,
      "reach": 6,
      "defense": 6
    },
    "heightCm": 183,
    "weightKg": 73,
    "color": "#22d3ee",
    "stance": "southpaw",
    "signatureMove": "body",
    "ability": {
      "id": "pace_control",
      "name": "페이스 유지",
      "description": "스태미나가 최대치의 30% 이하가 되면 회복량이 50% 증가하며, 60% 이상으로 회복하면 효과가 종료된다."
    },
    "hair": { "style": "short", "color": "#1a1512" },
    "photo": "faces/swimmer.png"
  }
];
