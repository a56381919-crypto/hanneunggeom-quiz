# 한능검퀴즈

한국사능력검정시험 40강을 시대별·강좌별 흐름으로 익히는 정적 PWA 학습 퀴즈 앱입니다.
아이폰·아이패드 사파리에서 바로 열고 **홈 화면에 추가**해 쓸 수 있으며, 서버·로그인 없이
기기(`localStorage`)에 프로필별 학습 기록을 저장합니다.

- 배포 주소: https://hanneunggeom-quiz.vercel.app
- GitHub: https://github.com/a56381919-crypto/hanneunggeom-quiz

## 학습 모드

| 모드 | 대상 급수 | 문항 형식 | 급수 기준(100점 환산) |
| --- | --- | --- | --- |
| 기본 | 4~6급 | 4지선다 | 80점↑ 4급 / 70점↑ 5급 / 60점↑ 6급 / 그 아래 재도전 |
| 심화 | 1~3급 | 5지선다 | 80점↑ 1급 / 70점↑ 2급 / 60점↑ 3급 / 그 아래 재도전 |

한능검 공식 기준(기본 50문항·70분·4지선다, 심화 50문항·80분·5지선다)을 따르되,
빠른 점검(10문항)·하프(25문항)·실전(50문항)으로 골라 풀 수 있습니다.

## 화면 구성 (하단 탭 5개)

1. **홈** — 기본↔심화 토글, 랜덤 10문항 / 틀렸던 문제 집중 10문항, 내 학습 현황(푼 문항·정답률·학습 강좌·연속 학습일), 이어 풀기, 프로필 칩
2. **강좌** — 1~40강 목록, 8개 시대 필터·검색, 강좌별 [핵심 정리](요점·키워드·대표 연표·★ 암기 체크) ↔ [퀴즈 풀기](즉시 채점·해설·사료 박스)
3. **모의고사** — 모드·문항 수(10/25/50)·제한 시간 선택, 번호표 그리드(푼 문제/안 푼 문제/별표), 이전·다음, 제출 확인, 점수·예상 급수·시대별 정답률·틀린 문제 해설, 오답노트 자동 저장
4. **연표·비교** — 핵심 연표(143건, 시대 필터·검색) / 헷갈리는 비교 표 16세트(시대 필터·검색)
5. **오답·기록** — 오답노트(기본/심화·시대 필터, 틀린 횟수, 오답 다시 풀기, 복습 완료), 최근 모의고사 이력, 프로필 관리(추가·전환·이름 변경·삭제), 학습 기록 초기화

## 데이터 구성

| 파일 | 내용 |
| --- | --- |
| `data/lectures.js` | `ERAS`(8개 시대), `LECTURES`(1~40강 제목·키워드·핵심 정리·대표 연표) |
| `data/questions-basic.js` | 기본 4지선다 141문항 |
| `data/questions-advanced.js` | 심화 5지선다 142문항 (사료 박스 `source`, 연대순 `order`, 통합·비교 문제 포함) |
| `data/compare.js` | `TIMELINE`(143건), `COMPARISONS`(16세트) |

- 총 **283문항** · 1~40강 모든 강좌에 기본 3문항 이상 + 심화 3문항 이상(1강은 2/2), 핵심 빈출 강좌는 추가 배치.
- 문항 객체: `{ id, lecture, type, source?, question, options, answer, explanation }` — `answer`는 0부터 시작하는 보기 인덱스.
- **저작권 원칙**: 교재 본문·판서 문구·기출 선택지 원문은 복제하지 않았습니다. 공개된 1~40강 목차 흐름만 구조로 사용하고, 모든 문항·보기·사료 단서·핵심 정리·연표·비교표·해설은 자체 제작했습니다.

### 문항 추가·수정 방법

`data/questions-basic.js`(또는 advanced)의 `window.QUESTIONS_BASIC.push(...)` 목록에 객체를 추가합니다.

```js
{ id: 'b-41-1', lecture: 12, type: 'concept',
  question: '문제 문장',
  options: ['보기1', '보기2', '보기3', '보기4'],
  answer: 0,
  explanation: '정답인 이유와 핵심 연도·키워드' }
```

수정 후 `python3 tests/verify_data.py`로 형식·배분을 검사합니다.

## 검증

```bash
python3 tests/verify_data.py     # 데이터 검증 (40강·문항 수·보기 수·answer·중복·빈 해설·연표/비교)
python3 tests/e2e.py             # 로컬 Playwright E2E (390·360·768px)
python3 tests/e2e.py --url https://hanneunggeom-quiz.vercel.app/ --mirror work/hanneunggeom-deploy-mirror --tag deploy
```

- `tests/e2e.py`는 이 샌드박스 Chromium의 HTTPS 제약 때문에, 배포본 검증 시 배포 URL에서 내려받은 미러 파일로 응답합니다(URL은 배포 주소 그대로). 파일은 SHA-256으로 로컬과 일치 확인합니다.
- 커버리지: 가로 스크롤 없음(390/360/768), 콘솔·페이지 에러 0, 홈 모드 토글, 강좌 필터·검색·상세·별 체크·퀴즈 정답/오답/해설, 모의고사 10문항 응시·번호표·별표·제출·점수·예상 급수·시대별 막대·오답 3문항 자동 누적, 연표/비교 검색·필터, 오답 다시 풀기·복습 완료, 프로필 추가·전환·이름 변경·새로고침 유지.

## 검증 기록 (2026-12-30)

- `tests/verify_data.py`: 통과 체크 2,898건 · 오류 0건 — 40강 전부, 기본 141 / 심화 142 / 총 283문항, 강좌별 배분(1강 2/2, 그 외 3+), 보기 4/5개, answer 범위, 보기 중복·빈 해설 0, ID 중복 0, 비교 16세트·연표 143건
- `tests/e2e.py --tag local`: **PASS 85 / FAIL 0** (390×844·360×740·768×1024, 가로 스크롤 0, 콘솔·페이지 에러 0)
- `tests/e2e.py --url https://hanneunggeom-quiz.vercel.app/ --mirror work/hanneunggeom-deploy-mirror --tag deploy`: **PASS 85 / FAIL 0** (배포본 15개 파일 SHA-256 전부 로컬과 일치, `index.html` `d83eb92c48fa…`)
- 사실 검수로 고친 문항: `a-11-2`(무신정변 이후 옳지 않은 보기를 이자겸으로 교체), `a-18-2`(병자호란 정묘호란 시점 보기 명확화), `a-35-2`(3·1 운동 설명 보기를 헌병 경찰 유지로 교체)
- 대표 스크린샷: `browser/hanneunggeom-home-390.png`, `browser/hanneunggeom-quiz-390.png`, `browser/hanneunggeom-exam-result-390.png`, `browser/hanneunggeom-ipad-768.png`

## PWA

- `manifest.json` — 이름·테마(`#F7F3EB`)·아이콘(192/512/maskable)
- `icons/` — `favicon.svg`, `favicon-32.png`, `favicon-64.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`(180)
- `sw.js` — 네트워크 우선 + 캐시 폴백(오프라인에서도 열림). 파일을 고칠 때 `CACHE` 버전을 올리면 이전 캐시가 정리됩니다.
- `index.html` — `viewport-fit=cover`로 아이폰 노치·홈 인디케이터 영역 대응

### 아이폰/아이패드 홈 화면 추가

사파리에서 배포 주소를 연 뒤 **공유 → 홈 화면에 추가**를 누르면 앱처럼 전체 화면으로 열립니다.

## 디자인

- 한지·오트밀 배경 `#F7F3EB`, 먹색 텍스트 `#1F2421`, 딥그린 포인트 `#2F5D50`, 황토골드 `#B8863B`
- 큰 글씨(본문 17px, 보기 16.5px, 최소 터치 영역 44~54px), 불필요한 안내 문구 최소화
- 390px(아이폰)·360px(작은 폰)·768px(아이패드) 반응형, 아이패드에서는 강좌 목록 2열
