# snowbrim

[English](README.en.md)

입력창 윗변에 눈이 쌓이고, 귀마개를 낀 눈사람이 눈뭉치를 던지는 작은 자바스크립트 라이브러리입니다.

[데모](https://naturalkei.github.io/snow-chat-t1/) · [기획서](docs/plan.md)

- 실행 의존성이 없고, gzip 기준 약 10KB입니다.
- 원래 화면의 클릭과 입력을 막지 않습니다.
- 운영체제의 동작 줄이기 설정을 따릅니다.
- 눈과 눈사람은 이미지 없이 코드로 그립니다.

## 설치

아직 npm에 배포하지 않았습니다. 저장소를 받아 빌드합니다.

```bash
git clone https://github.com/naturalkei/snow-chat-t1
cd snow-chat-t1
npm ci
npm run build
```

`dist/snowbrim.global.js`는 `<script>`용, `dist/snowbrim.js`는 ESM용 파일입니다.

## 사용법

```html
<script src="snowbrim.global.js"></script>
<script>
  const snow = snowbrim('#composer', { rememberKey: 'snow' })
</script>
```

React에서는 이펙트 안에서 만들고 정리합니다.

```jsx
useEffect(() => {
  const snow = snowbrim(ref.current)
  return () => snow.destroy()
}, [])
```

## 상호작용

| 행동 | 반응 |
|---|---|
| 글쓰기 | 커서 위의 눈이 튑니다. |
| Enter 또는 폼 제출 | 눈사람이 눈밭으로 눈뭉치를 던집니다. |
| 빈 곳 누르기 | 누른 자리로 눈뭉치가 날아와 터집니다. |
| 쌓인 눈 누르기 | 눈뭉치가 눈사람에게 날아갑니다. |
| 쌓인 눈 끌기(마우스, 펜) | 놓는 방향으로 던집니다. |
| 7초 안에 세 번 맞히기 | 눈사람이 무너졌다가 다시 일어납니다. |

## 옵션

| 이름 | 기본값 | 설명 |
|---|---|---|
| `depth` | `26` | 눈이 가장 두껍게 쌓이는 높이(px) |
| `fill` | `0.85` | 처음 쌓여 있는 정도(0~1) |
| `density` | `1` | 내리는 눈의 양(0~3) |
| `snowman` | `{}` | `side`, `offset`, `scale`, `accent`, `idle`을 정합니다. `false`면 눈만 쌓입니다. |
| `headroom` | `150` | 요소 위로 효과가 차지하는 높이(px) |
| `theme` | `'auto'` | `'light'` 또는 `'dark'`. 배경이 이미지라면 직접 정합니다. |
| `motion` | `'auto'` | `'still'`이면 멈춘 그림만 그립니다. |
| `dismissible` | `true` | 끄기 버튼 표시 |
| `dismissLabel` | `'Turn off snow'` | 끄기 버튼의 접근성 이름 |
| `rememberKey` | 없음 | 끈 상태를 기억할 `localStorage` 키 |
| `container` | `document.body` | 효과를 넣을 부모. `<dialog>` 안에서는 그 `<dialog>`를 넣습니다. |
| `zIndex` | `10` | 효과의 z-index |
| `seed` | 무작위 | 눈밭 모양을 고정하는 시드 |
| `onFrame` | 없음 | 프레임마다 든 시간(ms)을 받는 함수 |

## 메서드

| 이름 | 설명 |
|---|---|
| `throwAt(clientX, clientY)` | 화면 좌표로 던집니다. 던질 수 없으면 `false`를 돌려줍니다. |
| `shake()` | 쌓인 눈을 흔들어 날립니다. |
| `clear()` | 쌓인 눈을 치웁니다. |
| `pause()`, `resume()` | 멈추고 다시 움직입니다. |
| `dismiss()`, `restore()` | 끄고 다시 켭니다. |
| `update(options)` | 옵션을 바꿉니다. `container`, `zIndex`, `seed`, `fill`은 처음 만들 때만 적용됩니다. |
| `destroy()` | 화면에서 지우고 이벤트 연결을 끊습니다. |

`state`는 `running`, `still`, `paused`, `dismissed`, `destroyed` 중 하나입니다.

## 이벤트

대상 요소에서 받습니다.

| 이름 | `detail` |
|---|---|
| `snowbrim:throw` | `{ by: 'snowman' \| 'visitor' }` |
| `snowbrim:hit` | `{ down: boolean }`. 무너지면 `true` |
| `snowbrim:dismiss` | 없음 |

## 제한 사항

- 요소 위로 `headroom`만큼 빈 공간이 있어야 눈사람이 다른 글을 가리지 않습니다.
- 폭이 180px보다 좁으면 눈사람 없이 눈만 쌓입니다.
- 별도로 스크롤되는 영역 안에서는 빠르게 스크롤할 때 효과가 한 프레임 늦게 따라올 수 있습니다.
- 손가락으로는 눈을 끌 수 없습니다. 눈을 누르면 눈뭉치가 날아갑니다.

## 개발

```bash
npm run check   # 타입 검사, 테스트, 빌드
```

`main`에 병합하면 GitHub Actions가 `site` 폴더를 만들어 GitHub Pages에 배포합니다.

## 라이선스

[MIT](LICENSE)
