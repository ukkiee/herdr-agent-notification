# Agent Notification에 기여하기

[English](CONTRIBUTING.md) | **한국어**

버그 신고, 아이디어, 풀 리퀘스트를 환영합니다. 이슈와 풀 리퀘스트는 영어나 한국어로 쓰면 됩니다.

## 시작하기 전에

- **큰 변경은 이슈로 시작합니다.** 새 동작이나 알림을 다루는 방식의 변경이라면 먼저 이슈를 열어,
  코드를 쓰기 전에 생각을 맞춥니다. 작은 수정은 바로 풀 리퀘스트로 보내도 됩니다.
- **풀 리퀘스트는 작게** 합니다. 변경 하나와 그 테스트, 문서를 담습니다.

## 준비

필요한 것:

- mod를 써 볼 Mac과 0.1.16 이상의 [Herdr](https://herdr.dev) 데스크톱 앱, `PATH`의 `herdr-app`
- `install.mjs`를 돌리는 `node`
- 테스트와 린트를 돌리는 `bun`

그다음 클론에서 `bun install`을 한 번 실행합니다. 저장소의 의존성은 둘 다 개발용입니다. oxlint와,
`tools/mod-folders.test.mjs`가 import를 읽을 때 쓰는 oxc-parser를 설치합니다.

## 코드 구성

- **mod는 순수 JS입니다.** `mods/agent-notification/` 아래에 있고, 의존성도 빌드 단계도
  없습니다. mod 파일은 Herdr가 불러오는 형식인 `.js`이고, 스크립트와 테스트는 `.mjs`입니다.
  Herdr는 mod를 QuickJS로 돌리는데, QuickJS에는 bun과 node에 있는 것 일부가 없습니다. 그래서
  린트가 mod의 `.js` 파일에서 `setTimeout`, `setInterval`, `Intl`, `navigator`, `process` 전역과
  `Promise.race`를 막습니다.
- **포트와 어댑터 구조입니다.** `core/`(`domain/`, `app/`, `ports/`)에 판단, `adapters/in/`에 앱
  안 토스트, `adapters/out/`에 Herdr 호출과 알림 앱이 있고, `main.js`와 `mod.json`은 mod 루트에
  둡니다. import는 `adapters/in` → `core` ← `adapters/out` 방향으로만 갑니다. `core/`가
  `herdr`, `gpui-*`, `adapters/`를 import하거나, `main.js`를 import하거나, import가 순환하면
  린트가 실패합니다.
- **린트가 보지 못하는 폴더 규칙**은 `tools/mod-folders.test.mjs` 파일이 봅니다. 허용된 폴더 밖의
  모듈, 모듈 옆에 있지 않은 테스트, 파일을 가리키지 않는 상대 import가 있으면 실패합니다. 새
  폴더는 두 곳에 함께 더합니다. `.oxlintrc.json` 파일에 그 폴더의 override를, 그 테스트의 폴더
  목록에 그 폴더를.
- **판단은 `core/`에 둡니다.** `main.js`와 화면에는 자동 테스트가 없기 때문입니다.
- **테스트는 `node:test` API만 씁니다.** 그래서 `bun test`와 `node --test` 둘 다로 돕니다.
  한쪽에만 있는 기능을 쓰면 다른 쪽에서 깨집니다.
- **설치 스크립트**는 `install.mjs`이고 Node만 쓰며 의존성이 없습니다. mod와 함께 쓰는 값(설치
  기록의 위치와 키, 레이아웃의 toast 값과 감시 블록)은 mod의 `core/domain/`에서 import하므로 둘이
  갈라지지 않습니다. terminal-notifier 버전과 SHA-256은 `install.mjs`에만 있습니다.
- **mod 코드를 쓰기 전에** Herdr 앱 홈(`~/.config/herdr-app`)의 `AGENTS.md`, Herdr의 mod 작성
  안내를 읽으세요.

더 자세한 것은 문서에 있습니다.

- [`RECIPE.md`](RECIPE.md)(영어): 어떻게 만들었는지, 조심할 것, Phase 0 결과, 손으로 할
  확인("Done when")
- [`GLOSSARY.md`](GLOSSARY.md)(한국어): 이 프로젝트의 용어. 코드와 문서에서 이 용어를 씁니다.

## 테스트와 검사

- `bun run lint`: `.oxlintrc.json` 규칙으로 도는 oxlint. 경고도 실패로 칩니다.
- `bun tools/check.mjs`: 저장소의 모든 `*.test.mjs`를 돌린 뒤
  `herdr-app check mods/agent-notification`을 돌립니다. `herdr-app`이 없거나 실행할 수 없으면
  실패합니다. `HERDR_APP_CHECK=skip`이면 그 단계를 건너뛰었다고 적고, 그 밖의 값은 단계를
  돌리기 전에 거절합니다.
- `bun run check`: 린트 뒤에 `bun tools/check.mjs`. 푸시하기 전에 돌리세요.
- 테스트는 모듈 옆에 있습니다. `x.js` 옆의 `x.test.mjs`입니다. 하나만 돌리려면
  `bun test ./<파일>.test.mjs`나 `node --test <파일>.test.mjs`. `bun <파일>.test.mjs`처럼
  돌리면 테스트 러너 밖에서 돕니다.
- CI는 `main`에 푸시할 때마다, 그리고 풀 리퀘스트마다 macOS에서
  `bun install --frozen-lockfile`, `HERDR_APP_CHECK=skip`을 준 `bun run check`, 그다음
  `node --test install.test.mjs`를 돌립니다. 사용자는 `node`로 설치하므로 설치 스크립트는
  node에서도 통과해야 합니다. CI에는 Herdr 앱이 없으니 `herdr-app check`는 로컬에서 돌리세요.

## Herdr에서 확인하기

화면과 알림에는 자동 테스트가 없으니 바꾼 것을 앱에서 직접 봅니다. 무엇을 볼지는
[RECIPE.md](RECIPE.md)의 "Done when"에 있습니다.

1. Herdr가 켜진 채로 클론에서 `node install.mjs`를 실행합니다. 바뀐 파일을 테스트는 빼고 Herdr
   앱 홈에 복사하고, 앱 홈의 `mods/agent-notification`에서 클론의 mod에 없는 파일은 지웁니다.
   그러니 고치는 일은 그 폴더가 아니라 클론에서 하세요. 고칠 때마다 다시 실행하세요.
2. 앱 홈의 `mods/agent-notification`이 클론의 mod를 가리키는 링크이면 Herdr가 이미 클론의 mod를
   돌리고 있으므로, 설치 스크립트는 아무것도 바꾸지 않고 멈춥니다.
3. mod는 설치 스크립트가 설정한 개인 레이아웃에서만 Herdr의 알림을 받습니다. Herdr가 함께 주는
   레이아웃(`main`, `terminals`, `win98`)은 먼저 복제해야 합니다.
   `herdr-app do layout.clone --name <이름>`이 `<이름>-copy`를 만들고 그 레이아웃으로 바꿉니다.
4. `herdr-app check mods/agent-notification`은 Herdr의 스크립트 엔진으로 mod를 불러, node가 잡지
   못하는 것(`herdr`나 `gpui-*`에 없는 export, 잘못된 `mod.json`)을 알려 줍니다.
   `herdr-app status`는 창의 상태를 `errors`와 함께 보여 줍니다.

## 문서 맞추기

mod나 설치 스크립트가 하는 일이 바뀌면 같은 풀 리퀘스트에서 문서도 바꿉니다.

- **README.md와 README.ko.md 둘 다.** 둘을 맞대는 테스트는 없으니, 두 파일의 절과 그 안의 숫자를
  손으로 같게 맞춥니다.
- **RECIPE.md**: 만든 방식과 확인할 것이 바뀌었을 때.
- **GLOSSARY.md**: 새 용어가 생겼을 때.

## 풀 리퀘스트

- 풀 리퀘스트 양식을 채워 주세요. 무엇을 왜 바꿨는지, 어떻게 확인했는지.
- 커밋 제목은 기록의 꼴을 따릅니다. 종류, 쌍점, 그 커밋이 하는 일 순서이고, 영어나 한국어로
  씁니다. 예: `fix: …`. 쓰는 종류는 `feat:`, `fix:`, `docs:`, `refactor:`, `test:`,
  `chore:`(도구)입니다.
