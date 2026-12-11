# Agent Notification

[English](README.md) | **한국어**

[Herdr](https://herdr.dev) 데스크톱 앱(0.1.16 이상)의 mod입니다. macOS 전용입니다. Herdr가
내는 에이전트 알림(에이전트가 사람을 기다림, 보지 않는 사이 일을 마침)을 macOS 알림 센터로
보내서, 다른 앱을 쓰는 중에도 알 수 있게 합니다.

![macOS 알림 센터에 뜬 Herdr Notification의 에이전트 알림 두 개](preview.png)

**목차:** [하는 일](#하는-일) · [설치](#설치) · [사용](#사용) · [제거](#제거) ·
[문제 해결](#문제-해결) · [Mac에서 바뀌는 것](#mac에서-바뀌는-것) · [기여](#기여) ·
[라이선스](#라이선스)

## 하는 일

- **에이전트 알림이 시스템 알림이 됩니다.** "Herdr Notification" 이름과 Herdr 아이콘으로 뜨고,
  Herdr 창이 앞에 있든 뒤에 있든 같습니다. 제목은 Herdr의 앱 안 토스트와 같습니다(에이전트
  이름). 본문은 에이전트가 지금 하는 일이라고 알린 말(상태 메시지)이고, 없으면 그 터미널의
  제목입니다. 이때 스페이스와 탭은 본문 위에 붙습니다. 둘 다 없으면 본문은 Herdr 토스트처럼
  스페이스와 탭입니다. 스페이스와 탭 없이 온 알림은 본문 위에 아무것도 없고, 둘 다 없으면
  본문은 제목입니다.
- **누르면 그 자리로 갑니다.** Herdr가 앞으로 오고 그 에이전트가 보입니다. 다른 기계의
  스페이스에 있는 에이전트도 같습니다.
- **에이전트마다 알림 하나입니다.** 같은 에이전트의 새 알림이 앞의 것을 대체하므로, 막힘 알림은
  에이전트가 끝나면 끝남 알림으로 바뀝니다.
- **지난 알림은 사라집니다.** 에이전트가 다시 일하거나, 쉬는 상태가 되거나(끝난 뒤 사람이 봄),
  터미널이 닫히면 그 알림을 알림 센터에서 지웁니다.
- **Dock 배지가 막힌 에이전트 수를 셉니다.** Herdr Dock 아이콘의 숫자는 막힘 상태인 최상위
  에이전트 수이고, sub-agent는 세지 않습니다. 하나도 없으면 배지가 사라집니다.
- **소리는 없습니다.** 소리는 Herdr 설정대로 Herdr가 냅니다.
- **다른 알림은 창 안에 그대로 뜹니다.** Herdr의 오류·안내와 다른 mod의 알림은 지금처럼 창 안
  토스트로 보입니다. 다만 누르면 에이전트로 가는 알림(터미널을 가리키는 `agent.focus`)은 누가
  보냈든 에이전트 알림이므로, 다른 mod가 보낸 그런 알림도 시스템 알림이 됩니다.

언제 알릴지는 이 mod가 아니라 Herdr가 정합니다. Herdr는 사람이 보고 있는 에이전트(창이 앞에
있고 그 에이전트가 화면에 보임)와 sub-agent에는 알림을 내지 않으므로, 둘 다 시스템 알림도
없습니다.

## 설치

필요한 것:

- **macOS**와 **0.1.16 이상**의 Herdr 앱, 그리고 열린 Herdr 창
- **`PATH`의 `herdr-app`.** Herdr가 켜질 때마다 `~/.local/bin/herdr-app`을 만듭니다.
- 설치 스크립트를 돌릴 **Node.** Homebrew와 Xcode는 필요 없습니다.
- **쓰고 있는 개인 레이아웃.** Herdr가 함께 주는 레이아웃(`main`, `terminals`, `win98`)은
  읽기 전용이니 먼저 복제하세요. `herdr-app do layout.clone --name <이름>`이 `<이름>-copy`를
  만들고 그리로 바꿉니다.
- **GitHub 연결.** 설치 스크립트가 terminal-notifier 3.1.0을 GitHub에서 받습니다.

```sh
git clone https://github.com/ukkiee/herdr-agent-notification
cd herdr-agent-notification && node install.mjs
```

`install.mjs`가 하는 일:

1. **쓰기 전에 확인합니다.** 번들 ID `dev.herdr.app`로 Herdr를 찾고(Spotlight, 그다음
   `/Applications`와 `~/Applications`) 버전을 봅니다. terminal-notifier 3.1.0을 GitHub에서
   받아 zip의 SHA-256이 `e969d4ae20287da1ba55495ae31dcedd8e9069deb8ce4eed24f6561a5fc3e4d5`인지
   봅니다. 마지막으로 mod에 `herdr-app check`를 돌립니다. 그 앞의 확인이 실패하면 멈추고
   `Nothing was changed.`를 찍습니다. `herdr-app check`가 실패하면 그 문구 없이 check의 보고와
   종료 코드로 멈춥니다. 이때 check가 저장소의 `mods/agent-notification/` 폴더에 쓴
   `gpui-kit.d.ts`, `jsconfig.json` 파일은 남습니다. 통과할 때도 쓰는 파일이고, git은 무시합니다.
2. **알림 앱** `~/Applications/Herdr Notification.app`을 그 릴리스로 만듭니다. 이름을 "Herdr
   Notification"으로 바꾸고, 자체 번들 ID와 Herdr 아이콘(`Herdr.icns`)을 주고, 이 Mac에서 ad-hoc
   서명합니다. Apple Silicon과 Intel에서 모두 돕니다.
3. **mod를 복사합니다.** `~/.config/herdr-app/mods/agent-notification`(또는 `$HERDR_APP_HOME`
   아래)에 테스트는 빼고 넣습니다.
4. **설치 기록을 씁니다.** 같은 앱 홈의 `data/agent-notification/install.json`에 알림 앱과
   `herdr-app`의 위치를 적습니다.
5. **쓰고 있는 레이아웃을 설정합니다.** 최상위에 `"toast": "agent-notification"`을 넣어 Herdr가
   모든 알림을 이 mod에 넘기게 하고, 지난 알림을 지우고 배지를 맡는 0px 감시 블록
   `agent-notification-watch`를 넣습니다. 레이아웃의 다른 내용은 바꾸지 않습니다.

`Installed.`로 끝납니다. **업데이트하려면 `git pull` 뒤에 다시 실행하세요.** 두 번 실행해도
같은 것이 두 번 들어가지 않고, 이미 있는 것에는 `already the same`, `already set up`을 찍습니다.

다음 때는 레이아웃을 설정하지 않고, 어떻게 하면 되는지 안내를 찍습니다.

- **쓰고 있는 레이아웃이 Herdr가 함께 주는 것일 때**: 복제한 뒤 다시 실행하세요.
- **레이아웃에 다른 `"toast"` mod가 있을 때**: 그대로 둡니다.
- **응답하는 Herdr 창이 없을 때**: Herdr를 연 뒤 다시 실행하세요.

설정하는 레이아웃은 지금 쓰고 있는 것 하나입니다. **나중에 다른 레이아웃으로 바꾸면, 그
레이아웃을 띄운 채 설치 스크립트를 다시 실행하세요.**

### Intel Mac

Herdr 앱은 Intel 빌드를 내지 않고, 공식 설치 스크립트는 Intel Mac에서 멈춥니다. 대신 Herdr를
소스로 빌드하세요. 설치 스크립트는 소스 빌드를 받아들입니다.

- **번들 ID로 찾습니다.** `~/Applications`에 있어도 찾습니다.
- **버전은 읽지 못합니다.** 소스 빌드는 버전이 `0.0.1`로 나옵니다. 설치 스크립트는
  `herdr-app --version`이 말하는 버전을 담은 `Warning:` 줄을 찍고 계속합니다. 빌드가 0.1.16
  이상인지 직접 확인하세요.
- **알림 앱은 같습니다.** terminal-notifier 릴리스가 x86_64와 arm64를 모두 담고 있어 알림 앱에는
  빌드 도구가 필요 없습니다.

### 알림 권한

macOS는 "Herdr Notification"이 알림을 보여도 되는지 한 번 묻습니다. 앱이 알림을 한 번 보내기
전에는 묻지 않으므로, mod가 시작할 때 "Agent alerts will show here." 알림 하나를 보냅니다.
허용하세요.

허용하기 전까지 에이전트 알림은 Herdr 창 안에 뜨고, 어디서 켜는지 알려 주는 줄이 붙습니다.
나중에 바꾸려면 **시스템 설정 › 알림 › Herdr Notification**으로 가세요. mod는 시작할 때와 60초마다
권한을 다시 봅니다.

## 사용

- **Herdr 알림을 한 묶음으로 쌓으세요.** macOS는 기본으로 에이전트마다 알림을 따로 쌓을 수
  있습니다. 한 묶음으로 보려면 **시스템 설정 › 알림 › Herdr Notification › 알림 그룹 설정**을
  **앱별**로 바꾸세요. 설치 스크립트는 이를 안내만 하고 설정은 바꾸지 않습니다.
- **알림을 누르면** Herdr가 그 에이전트를 띄운 채 앞으로 옵니다.
- **mod를 깐 Mac마다 알립니다.** mod를 여러 Mac에 깔았고 그 Mac들의 Herdr가 같은 스페이스를
  보여 주면, 같은 에이전트 알림이 그 에이전트를 보고 있지 않은 Mac마다 뜹니다. Herdr 창이 앞에
  있고 그 에이전트가 화면에 보이는 Mac에는 뜨지 않습니다. 알림은 Mac마다 따로 쌓이므로 앞에 있는
  Mac에서는 하나만 보입니다. 에이전트가 다시 일하거나 터미널이 닫히면 그 알림은 모든 Mac에서
  지워집니다. 쉬는 상태가 되면 Herdr가 그 에이전트를 쉬는 상태로 보여 주는 Mac에서 지워지고,
  아직 끝남으로 보여 주는 Mac에는 남을 수 있습니다. 한 Mac에서 제거해도 다른 Mac은 계속 알립니다.
- **배너·알림 방식과 잠금 화면 표시**도 시스템 설정의 같은 곳에서 바꿉니다.
- **잠긴 Mac은 잠금 화면에 알림을 보여 줄 수 있습니다.** 에이전트 이름, 상태 메시지나 터미널
  제목, 스페이스와 탭도 보일 수 있습니다. 원치 않는 Mac에서는 그 Mac의 같은 곳에서 잠금 화면 표시를 끄세요.
- **다른 알림은 카드 하나 크기로 잘립니다.** Herdr는 자기 것이 아닌 toast mod에 340×72 고정
  카드를 줍니다. 그래서 다른 mod나 Herdr의 긴 알림은 카드에 들어가는 줄까지만 보이고 나머지는
  잘립니다. Herdr 기본 토스트는 내용에 맞게 늘어나지만 이 mod의 토스트는 그럴 수 없습니다.
- **로그인이 필요한 기계**의 토스트는 지금처럼 `hc machine login` 명령과 Copy 버튼을 보여
  줍니다.

## 제거

```sh
node install.mjs --uninstall
```

설치가 넣은 것만 지우고, 항목마다 `removed`나 `not found`를 찍습니다.

- **모든 개인 레이아웃에서**: 값이 `agent-notification`인 `"toast"`와 감시 블록
  `agent-notification-watch`. 다른 toast mod와 레이아웃의 나머지는 그대로 둡니다.
- **mod 폴더.** 링크(개발자가 체크아웃에 걸어 둔 링크)이면 그대로 둡니다.
- **알림 앱.** 번들 ID가 이 mod의 것일 때만 지웁니다.
- **설치 기록**과 mod가 남긴 실패 기록.

`Uninstalled.`로 끝납니다. 남긴 것은 `Note:` 줄로 알립니다.

제거한 뒤:

- **Herdr가 에이전트 알림을 다시 자기 앱 안 토스트로** 보여 줍니다.
- **알림 센터에 이미 뜬 알림은 남습니다.** 알림 센터에서 지우세요.
- **Dock 배지는 제거할 때의 숫자로 남습니다.**

## 문제 해결

**에이전트 알림이 시스템 알림이 아니라 Herdr 창 안에 뜹니다.** 그 아래 줄이 이유를 말합니다.

- **`Notifications are off or not yet allowed: System Settings › Notifications › Herdr Notification.`**
  시스템 설정 › 알림 › Herdr Notification에서 알림을 허용하세요. mod가 60초 안에 알아챕니다.
- **`Herdr Notification cannot run: run node install.mjs again.`** 알림 앱이 없거나 실행되지
  않습니다. 설치 스크립트를 다시 실행하세요.
- **`Agent Notification is not set up: run node install.mjs.`** 설치 기록이 없습니다.
- **`Herdr Notification did not answer within 5 s.`** 알림 앱이 5초를 넘겨 멈춰졌습니다.
- **`Herdr Notification failed (exit N).`** 알림 앱이 그 종료 코드로 끝났습니다.

아래 줄이 없는 알림은 Herdr가 막 켜져 mod가 아직 아무것도 확인하지 않았을 때 온 것입니다.

**알림이 Herdr 기본 토스트로만 뜨고 시스템 알림이 없습니다.** 쓰고 있는 레이아웃이 설정되지
않았습니다. Herdr가 함께 주는 레이아웃, 다른 toast mod가 있는 레이아웃, 설치 뒤에 바꾼
레이아웃이 그렇습니다. `node install.mjs`를 실행하고 안내를 읽으세요.

**본문에 스페이스와 탭만 보입니다.** 알림이 왔을 때 Herdr의 터미널 목록에서 에이전트가 상태
메시지를 알리지 않았고 터미널에 제목도 없었습니다. mod는 보낼 때 그 목록만 읽고 따로 묻지
않습니다.

**알림이 한 묶음이 아니라 에이전트마다 따로 쌓입니다.** 알림 그룹 설정을 앱별로 바꾸세요
([사용](#사용) 참고).

**설치 스크립트가 멈춥니다.** 이유를 찍고, 쓰기 전에 멈췄으면 `Nothing was changed.`를 찍습니다.
`herdr-app check`가 실패하면 그 대신 check의 보고를 보여 줍니다([설치](#설치) 참고).

- **`herdr-app not found on PATH`**: Herdr를 한 번 켜고 `~/.local/bin`을 `PATH`에 넣은 뒤 다시
  실행하세요.
- **`Agent Notification needs Herdr 0.1.16 or newer`**: Herdr를 업데이트하세요(Settings >
  Updates).
- **`... has SHA-256 ..., not the expected ...`**: 받은 파일이 설치 스크립트가 믿는 릴리스가
  아닙니다. 쓰지 않습니다.
- **`... has bundle ID ..., not io.github.ukkiee.herdr-notification`**:
  `~/Applications/Herdr Notification.app` 자리에 다른 앱이 있습니다. 치운 뒤 다시 실행하세요.

**업데이트 뒤 알림이 멈췄습니다.** 설치 스크립트가
`built from terminal-notifier 3.1.0 with ...'s icon`을 찍었다면 앱을 바꾼 것입니다. 시스템 설정
› 알림 › Herdr Notification에서 알림이 아직 허용돼 있는지 보세요.

## Mac에서 바뀌는 것

- **`~/Applications/Herdr Notification.app`**: 알림 앱.
- **Herdr 앱 홈**(`~/.config/herdr-app` 또는 `$HERDR_APP_HOME`): `mods/agent-notification/`의
  mod, `data/agent-notification/install.json`의 설치 기록, 그리고 보내기가 실패하면
  `data/agent-notification/failed/`에 알림마다 파일 하나. mod가 읽어 창 안에 보여 주고 지웁니다.
- **쓰고 있는 개인 레이아웃**: `"toast"`와 감시 블록([설치](#설치) 참고). 그 뒤로 Herdr의 모든
  알림이 다른 mod의 것까지 이 mod를 거칩니다.
- **Herdr 공유 상태**: 키 `agent-notification.ready`. 알림 앱이 알림을 받을 수 있는지 담습니다.
- **Herdr의 Dock 배지.**
- **실행하는 프로그램**: 알림을 보내고, 지우고, 권한을 확인하는 알림 앱, 그리고 알림을 누르면
  `herdr-app do agent.focus --terminal <주소>`. mod는 네트워크에 연결하지 않고, 설치 스크립트가
  GitHub에서 파일 하나를 받습니다.

어떻게 만들었고 무엇을 조심할지는 [RECIPE.md](RECIPE.md) 파일(영어)에 있습니다.

## 기여

버그 신고, 아이디어, 풀 리퀘스트를 환영합니다. 영어나 한국어로 쓰면 됩니다. 준비하고,
테스트하고, 변경을 보내는 방법은 [CONTRIBUTING.ko.md](CONTRIBUTING.ko.md) 파일에 있습니다.

## 라이선스

MIT, [LICENSE](LICENSE) 파일을 보세요.

알림 앱은 [terminal-notifier](https://github.com/julienXX/terminal-notifier) 3.1.0으로 만듭니다.
terminal-notifier는 MIT 라이선스이고, 이 저장소에 넣지 않고 설치할 때 받습니다. 그 라이선스의
고지:

> All the works are available under the MIT license. Except for ‘Terminal.icns’, which is a
> copy of Apple’s Terminal.app icon and as such is copyright of Apple.
>
> Copyright (C) 2012-2016 Eloy Durán eloy.de.enige@gmail.com, Julien Blanchard julien@sideburns.eu
