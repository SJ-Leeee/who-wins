# 그래서 누가 이김?

> 축구 선수랑 야구 선수가 맨손으로 붙으면 누가 이김?

술자리에서 나올 법한 질문을 3D 격투로 확인하는 웹 게임입니다.
종목별 특징을 가진 가상 선수끼리, 또는 내 얼굴 특징으로 만든 캐리커처 선수를 링에 올려 싸우게 합니다.

> **개발 중입니다.** 기능과 화면은 계속 바뀝니다.

## 기원

[젝커톤 2026](https://github.com/Gwanhun-Kim/Jackathon2026_Group5) 5조가 해커톤에서 만든 데모
([배포판](https://jackathon2026gwanhun.vercel.app/))를 팀원 한 명이 이어서 고도화한 레포입니다.
원본 레포를 포크하지 않고 새로 짰으며, 원본에서는 승패 계산 규칙과 기획 수치(스탯·특수능력)만 가져왔습니다.

원본 팀: [Gwanhun-Kim](https://github.com/Gwanhun-Kim) · [zzjiho](https://github.com/zzjiho) · [korbox](https://github.com/korbox) · [SJ-Leeee](https://github.com/SJ-Leeee)

## 할 수 있는 것

- **관전 모드**: 두 선수를 고르면 한 판을 3D로 재생하고, 같은 대진을 100판 돌린 승률을 보여줍니다.
- **PvP 심리전**: 링크로 친구를 불러 매 라운드 동시에 행동(잽·강타·가드·회피·주특기)을 고릅니다. 서버 없이 브라우저끼리 직접 연결합니다. 혼자면 봇과 붙습니다.
- **내 선수 만들기**: 사진을 넣으면 얼굴 특징(얼굴 폭, 눈 크기, 코 길이 등 13가지)을 읽어 캐리커처를 만듭니다. 사진 없이 슬라이더로 만들어도 됩니다. 키·몸무게·스탯·주특기를 정해 저장합니다.

### 사진과 개인정보

- 사진은 **브라우저 안에서만** 처리합니다. 서버로 보내지 않고 저장하지도 않습니다.
- 사진에서 읽는 것은 숫자로 된 특징값뿐이고, 캐리커처는 그 숫자로 다시 그린 그림입니다. 원본 사진은 복원할 수 없습니다.
- 직접 만든 선수는 그 브라우저의 `localStorage`에만 저장됩니다.
- 기본으로 들어 있는 선수 6명은 모두 가상 인물입니다.

## 실행

Node.js 20 이상이 필요합니다.

```sh
npm install
npm run dev      # http://127.0.0.1:5180
npm test         # 계산·PvP 판정·얼굴 특징 테스트
npm run build    # 타입 검사 + dist/ 생성
```

처음 실행하기 전에 아래 **동작 파일 준비**를 먼저 하세요. 동작 파일이 없으면 경기 화면이 열리지 않습니다.

### 동작 파일 준비

선수 몸과 동작은 [Adobe Mixamo](https://www.mixamo.com/)의 FBX 파일을 씁니다.
Mixamo 약관상 파일 자체를 재배포할 수 없어서 이 레포에는 넣지 않았습니다 (`public/anim/`은 `.gitignore`).
Mixamo에 로그인해 아래 동작을 골라 **FBX Binary, 30fps**로 받고 `public/anim/<파일 이름>.fbx`로 저장하세요.

- 캐릭터는 Mixamo 기본 뼈대(`mixamorig`)를 쓰는 아무 캐릭터나 됩니다 (예: Y Bot).
- `idle.fbx`만 **With Skin**으로, 나머지는 **Without Skin**으로 받아도 됩니다. 몸 메시는 `idle.fbx`에서 뼈대만 읽고 새로 만듭니다.
- 동작 이름은 Mixamo 검색어 예시입니다. 비슷한 동작이면 됩니다.

| 파일 | 동작 | Mixamo 검색어 예시 |
|---|---|---|
| `idle` | 복싱 대기 자세 | Boxing Idle |
| `jab` | 앞손 잽 | Lead Jab |
| `cross` | 뒷손 스트레이트 | Cross Punch |
| `hook` | 훅 | Hook Punch |
| `upper` | 어퍼컷 | Uppercut |
| `body` | 몸통 치기 | Body Jab Cross |
| `kick` | 앞차기 | Mma Kick |
| `round` | 돌려차기 | Roundhouse Kick |
| `block` | 막기 | Center Block |
| `dodge` | 피하기 | Dodging |
| `hit` | 얼굴 맞음 | Head Hit |
| `bighit` | 크게 맞음 | Big Head Hit |
| `bodyhit` | 몸통 맞음 | Stomach Hit |
| `ko` | 쓰러짐 | Knocked Out |
| `victory` | 승리 | Victory |
| `stepF`, `stepB` | 앞·뒤 스텝 | Step Forward, Step Backward |
| `strafeR` | 옆 스텝 | Right Strafe |

### 배포

서버가 필요 없습니다. 정적 호스팅(Vercel, Netlify, GitHub Pages 등)에 `dist/`를 올리면 됩니다.
동작 파일이 레포에 없으므로 **레포를 연결해 호스팅 쪽에서 빌드하면 동작 파일이 빠집니다.**
동작 파일을 넣은 로컬에서 빌드한 `dist/`를 그대로 올리세요.

```sh
npm run build
npx vercel deploy dist --prod     # Vercel 예시
```

얼굴 인식 모델은 `public/mediapipe/`에 들어 있어 외부 CDN 없이 동작합니다.
PvP 연결의 첫 만남(시그널링)에만 [PeerJS](https://peerjs.com/) 공개 서버를 씁니다.

## 구조

| 폴더 | 내용 |
|---|---|
| `src/core/` | 승패 계산. `sim.ts` 관전용 한 판·100판 승률, `duel.ts` PvP 라운드 판정. 화면과 무관한 순수 함수, 시드 고정 |
| `src/character/` | 선수 형식, 기본 선수 6명, 저장(`localStorage`) |
| `src/face/` | 얼굴. 사진 → 랜드마크 → 특징값(`build.ts`, `features.ts`), 특징값 → 3D 머리·얼굴 그림·머리카락(`head.ts`, `draw.ts`, `hair.ts`) |
| `src/avatar/` | 공통 몸. 같은 뼈대 위에 키·체형·팔 길이를 반영한 이음매 없는 몸을 만들고 머리를 얹음 |
| `src/fight/` | 경기 3D 연출. 계산 결과를 받아 재생만 함. 관통 막기, 타격 효과, 소리 |
| `src/net/` | PvP 연결 (WebRTC P2P) |
| `src/ui/` | 화면: 홈, 선수 선택, 내 선수 만들기, 관전, 대전 |
| `tests/` | 계산·판정·특징 측정 테스트 (Vitest) |

개발용 페이지 `dev.html`에서 몸·얼굴·동작을 따로 볼 수 있습니다.

```
/dev.html?m=body              전신
/dev.html?m=face&a=0.35       얼굴, 돌린 각도
/dev.html?clip=kick&t=0.55    동작을 특정 시점에 멈춰 보기
/?debug                       경기 중 관통 깊이·적중 거리를 window.__fight 에 기록
```

## 어떻게 동작하나

### 얼굴: 사진을 따라 그리지 않고 특징만 과장한다

1. [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)로 얼굴 점 468개를 찾습니다.
2. 기준 얼굴에 정렬한 뒤 13가지 특징값을 잽니다 (0 = 평균). 여러 장을 넣으면 합쳐서 잽니다.
3. 피부·머리색은 화풍 팔레트에서 가장 가까운 색으로, 눈썹 굵기·수염·입 벌림은 사진 밝기로 판단합니다.
4. 기준 얼굴을 특징값 × (1 + 과장 정도)만큼 변형하고, 눈·코·입은 툰 화풍으로 직접 그립니다.

측정은 변형의 역함수가 되도록 맞춰 있어서, 슬라이더로 만든 얼굴을 다시 재면 같은 값이 나옵니다 (`tests/features.test.ts`).

### 경기: 계산이 정하고, 무대는 재생만 한다

- 승패는 스탯과 시드 난수로 `core/`가 먼저 정합니다. 3D 무대는 그 결과를 연출만 합니다.
- PvP는 두 기기가 같은 계산을 각자 합니다. 선택은 해시를 먼저 교환한 뒤 공개하므로(commit-reveal) 상대 선택을 보고 바꿀 수 없습니다.
- 주먹·발이 상대 몸을 뚫지 않도록 매 프레임 팔·다리를 IK로 표면 밖으로 밀어내고, 적중 순간에는 표면에 정확히 닿게 끌어당깁니다.

### PvP 상성

매 라운드 15초 안에 동시에 고릅니다. 최대 12라운드, KO가 없으면 남은 체력으로 판정합니다.

| 행동 | 이기는 상대 | 지는 상대 |
|---|---|---|
| 잽 | 강타·주특기(먼저 닿음), 회피(따라가 맞힘) | 가드 |
| 강타 | 가드(뚫고 깎음) | 회피(반격당함), 잽 |
| 가드 | 잽 (투지 회복) | 강타 |
| 회피 | 강타·주특기(피하고 반격) | 잽 |
| 주특기 | 투지 3칸 필요. 강타의 강화판 | 회피 |

## 기술

TypeScript · Vite · [three.js](https://threejs.org/) · [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) · [PeerJS](https://peerjs.com/) · Vitest

## 라이선스

코드는 [MIT](LICENSE)입니다. 단, 아래 파일은 원저작자의 조건을 따르며 MIT에 포함되지 않습니다.
동작 파일(Mixamo)은 레포에 없고, 받아 쓰는 사람이 Mixamo 약관을 따릅니다.

| 파일 | 출처 | 조건 |
|---|---|---|
| `public/mediapipe/*`, `tools/canonical_face_model.obj` | [Google MediaPipe](https://github.com/google-ai-edge/mediapipe) | Apache License 2.0 |
