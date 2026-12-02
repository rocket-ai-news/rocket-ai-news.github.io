# Rocket AI 뉴스 🚀

Rocket AI(Threads·Instagram `@_rocket_ai_`)가 매일 전하는 AI 뉴스를 날짜별로 모아 보는 정적 아카이브 사이트입니다. GitHub Pages로 배포합니다.

## 구성

- `index.html`: 사이트 전체. HTML, CSS, JavaScript, 기사 데이터가 한 파일에 들어 있어 빌드 과정이 없습니다.
- `.nojekyll`: GitHub Pages가 Jekyll 처리를 건너뛰고 파일을 그대로 제공하도록 합니다.

## 기능

- 기사 목록: 월 > 일 단위로 묶어 최신순 표시, 첫 기사는 리드 기사로 크게 표시
- 상세 보기: 주요 항목, 전문, 원문 출처, 이전·다음 글, 같은 날 기사 목록 (`#/post/<id>` 주소로 바로 열림)
- 날짜 선택: 넓은 화면은 오른쪽 레일의 달력, 좁은 화면은 날짜 버튼의 팝업 달력
- 검색: 헤드라인·요약·본문을 한국어/영어 모두에서 검색 (전체 날짜 대상)
- 구분 필터: 속보, 국내 소식, 오전 요약, 심층 분석, 방금 들어온 소식, 주간 TOP 5, 도구 소개
- 한국어/English 전환, 자동/라이트/다크 테마 (선택은 브라우저에 저장)

## 업데이트 방법

새 기사는 `index.html`의 `POSTS` 배열 맨 앞에 추가하고(최신순), 이 저장소에 커밋·푸시하면 GitHub Pages에 반영됩니다. 사이트 업데이트는 모두 이 저장소로 푸시합니다.

기사 항목 형식:

```js
{ "id": "고유-id", "cat": "breaking", "time": "19:41", "date": "2026-12-02", "koOnly": true,
  "ko": { "title": "...", "summary": "...", "source": "...", "blocks": [{ "label": "...", "text": "..." }], "sources": [{ "label": "...", "url": "https://..." }] },
  "en": { ... } }
```

`cat`은 `breaking`, `korea`, `daily`, `deep`, `justin`, `top5`, `tool` 중 하나입니다. 영어 번역이 없는 기사는 `koOnly: true`로 두면 영어 화면에 "Korean only" 표시가 붙습니다.

푸시 전 확인:

```sh
# 인라인 스크립트 문법 확인
python3 -c "import re;s=open('index.html',encoding='utf8').read();open('/tmp/rai.js','w',encoding='utf8').write(re.findall(r'<script>(.*?)</script>',s,re.S)[-1])" && node --check /tmp/rai.js
```

## GitHub Pages 설정

저장소 Settings > Pages에서 Source를 `Deploy from a branch`, 브랜치 `main`, 폴더 `/ (root)`로 지정합니다.
