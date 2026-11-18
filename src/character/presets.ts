// 프리셋 선수: 실존 인물이 아니라 종목별 특징을 가진 가상 선수.
// 스탯·체격·특수능력은 해커톤 기획팀 수치 그대로 (스탯 합 49). 얼굴은 특징값만 있다 (사진 없음).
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
    "face": {
      "shape": {
        "faceWidth": 0.48,
        "faceLength": -0.02,
        "jaw": 0.52,
        "chin": 0.42,
        "forehead": -1.16,
        "eyeSize": -0.06,
        "eyeGap": -0.3,
        "eyeTilt": 0.5,
        "browHeight": -1.26,
        "noseLength": 0.12,
        "noseWidth": -0.48,
        "mouthWidth": -0.84,
        "lips": 0.43
      },
      "exag": 0.55,
      "brow": 0.6,
      "beard": "none",
      "skin": "#e3ae87",
      "hair": "#151112",
      "hairStyle": "short"
    }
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
    "face": {
      "shape": {
        "faceWidth": -0.71,
        "faceLength": -1.46,
        "jaw": 0.62,
        "chin": 1.14,
        "forehead": 0.42,
        "eyeSize": 0.88,
        "eyeGap": 0.22,
        "eyeTilt": -0.62,
        "browHeight": -0.71,
        "noseLength": -0.1,
        "noseWidth": 0.9,
        "mouthWidth": -0.9,
        "lips": 1.02
      },
      "exag": 0.55,
      "brow": 0.55,
      "beard": "full",
      "skin": "#6c3f28",
      "hair": "#151112",
      "hairStyle": "buzz"
    }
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
    "face": {
      "shape": {
        "faceWidth": 1.58,
        "faceLength": 1.4,
        "jaw": -0.18,
        "chin": 0.02,
        "forehead": 0.4,
        "eyeSize": -0.56,
        "eyeGap": -0.52,
        "eyeTilt": 0.26,
        "browHeight": 0.71,
        "noseLength": 0.26,
        "noseWidth": -0.18,
        "mouthWidth": 0.85,
        "lips": 0.76
      },
      "exag": 0.55,
      "brow": 0.55,
      "beard": "none",
      "skin": "#e3ae87",
      "hair": "#151112",
      "hairStyle": "short"
    }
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
    "face": {
      "shape": {
        "faceWidth": -0.49,
        "faceLength": -0.43,
        "jaw": -0.82,
        "chin": -0.62,
        "forehead": 0.94,
        "eyeSize": -0.2,
        "eyeGap": 0.26,
        "eyeTilt": 0.4,
        "browHeight": 1.16,
        "noseLength": 0.7,
        "noseWidth": -0.62,
        "mouthWidth": 0.21,
        "lips": -1.6
      },
      "exag": 0.55,
      "brow": 0.35,
      "beard": "none",
      "skin": "#f0c6a6",
      "hair": "#2c1e17",
      "hairStyle": "long"
    }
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
    "face": {
      "shape": {
        "faceWidth": -1.17,
        "faceLength": -0.3,
        "jaw": 0.22,
        "chin": -0.34,
        "forehead": -0.16,
        "eyeSize": 0.2,
        "eyeGap": 0.78,
        "eyeTilt": -0.64,
        "browHeight": 0.8,
        "noseLength": -0.28,
        "noseWidth": 0.44,
        "mouthWidth": -0.76,
        "lips": -0.79
      },
      "exag": 0.55,
      "brow": 0.65,
      "beard": "none",
      "skin": "#e3ae87",
      "hair": "#2c1e17",
      "hairStyle": "short"
    }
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
    "face": {
      "shape": {
        "faceWidth": 0.34,
        "faceLength": 0.8,
        "jaw": -0.34,
        "chin": -0.64,
        "forehead": -0.48,
        "eyeSize": -0.26,
        "eyeGap": -0.42,
        "eyeTilt": 0.06,
        "browHeight": -0.68,
        "noseLength": -0.68,
        "noseWidth": 0.0,
        "mouthWidth": 1.46,
        "lips": 0.16
      },
      "exag": 0.55,
      "brow": 0.7,
      "beard": "none",
      "skin": "#e3ae87",
      "hair": "#4b3021",
      "hairStyle": "short"
    }
  }
];
