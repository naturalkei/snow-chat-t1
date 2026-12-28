# 작업 안내

## 규칙

- 푸시 전에 `npm run check`를 통과시킨다. CI를 테스트 러너로 쓰지 않는다.
- 커밋 메시지는 Conventional Commits를 따른다.
- 실행 의존성을 추가하지 않는다. 그림은 코드로 직접 그리고, 다른 서비스의 캐릭터나 그림을 베끼지 않는다.
- 문서 제목은 명사형으로 쓴다.

## Actions 예산

- 기능 단위로 묶어 한 번 푸시한다. 열린 PR은 하나로 유지한다.
- `gh workflow run`, `gh run rerun`은 하지 않는다. 필요하면 저장소 주인에게 요청한다.
- 워크플로를 고칠 때는 `timeout-minutes`와 `concurrency`를 유지하고, cron은 쓰지 않는다.
