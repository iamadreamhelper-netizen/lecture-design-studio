# 강의설계 스튜디오 (화면 시안)

질문에서 출발해 이론 자료 → 키워드 → 마인드맵 → PT·원고까지 강의를 설계하는 웹 도구의 클릭 가능한 시안입니다.

## 다섯 단계
1. **질문·배경**: 강의로 풀 질문을 적으면 주제와 검색어를 제안
2. **주제·자료**: 논문·책만, 국내(KCI)·국외(OpenAlex) 피인용순을 번갈아 배치, 최근 5년 기본
3. **키워드**: 제안 키워드 선택·직접 추가, 원고 만들기, HWPX(한글) 저장
4. **매핑**: 방사형 마인드맵, 하위 노드 추가(키워드 목록에 자동 반영), Ctrl+휠 확대·축소, Shift+끌기 이동
5. **PT 제작**: 슬라이드 편집, 이미지 추가, 인포그래픽, 문장 다듬기, PDF(인쇄)

작업 내용(질문, 키워드, 매핑, 슬라이드, 원고)은 브라우저에 자동 저장되어 새로고침해도 남습니다. 상단 **새로 시작**을 누르면 지우고 예시로 돌아갑니다. (같은 브라우저에서만 이어집니다. 슬라이드 이미지가 커서 저장 공간을 넘으면 이미지만 빼고 저장합니다.)

## 실행
### 화면만 보기 (GitHub Pages)
빌드 과정이 없습니다. Pages에서 `index.html`이 그대로 열립니다. 이때는 저장 서버가 없어 상단에 "서버 미연결"이 뜨고, 의견·자료 저장은 동작하지 않습니다.

### 서버 실행 (의견·자료 저장)
Node.js 18 이상이 필요합니다. 처음 한 번 `npm install`로 Claude SDK를 설치합니다.
```
npm install
npm start          # 또는 node server/server.js
```
브라우저에서 http://localhost:8787 을 열면 화면과 저장 기능이 함께 동작합니다. 저장한 내용은 `data/` 폴더에 쌓입니다 ([data/README.md](data/README.md)).

다른 주소에 서버를 올렸다면, Pages 화면 주소 뒤에 `?api=https://서버주소`를 한 번 붙여 열면 그 브라우저가 기억합니다 (`?api=off`로 해제).

| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `PORT` | 8787 | 서버 포트 |
| `HOST` | 127.0.0.1 (`PORT`를 정하면 0.0.0.0) | 접속을 받을 주소 |
| `DATA_DIR` | `./data` | 저장 폴더 |
| `ALLOW_ORIGIN` | Pages 주소, localhost | 서버를 부를 수 있는 화면 주소(쉼표 구분) |
| `ACCESS_CODE` | 없음 | 정하면 저장·조회에 이 코드가 필요 (인터넷 배포 시 필수) |
| `STORAGE` | local | `github`이면 저장소 `data/`에 커밋 |
| `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH` | – , – , main | `STORAGE=github`일 때 사용 |
| `ANTHROPIC_API_KEY` | 없음 | 정하면 ① 'Claude에게 주제 제안 받기'가 실제 Claude를 부름. 없으면 예시 제안 |
| `CLAUDE_MODEL` | claude-opus-5-5 | 주제 제안에 쓸 모델 |

### 인터넷에 올리기 (Render 무료)
무료 서버는 재시작하면 디스크가 지워지므로, 인터넷 서버는 저장 내용을 **별도 비공개 저장소(`lecture-design-studio-data`)의 `data/` 폴더에 커밋**합니다 (`STORAGE=github`). 이 저장소는 공개라서, 의견·원고에 담긴 이름이나 학생 이야기가 드러나지 않도록 저장소를 나눴습니다.

1. GitHub에서 **비공개(Private)** 저장소를 하나 만들고(예: `lecture-design-studio-data`, README 포함), [Fine-grained token](https://github.com/settings/personal-access-tokens/new)을 만듭니다. Repository access는 그 데이터 저장소 하나, 권한은 **Contents: Read and write**만 줍니다. `render.yaml`의 `GITHUB_REPO`를 그 저장소로 맞춥니다.
2. [Render 블루프린트 배포](https://render.com/deploy?repo=https://github.com/iamadreamhelper-netizen/lecture-design-studio)를 열고 GitHub 계정을 연결합니다. 저장소의 `render.yaml`이 설정을 채웁니다.
3. 입력 칸을 채웁니다. `GITHUB_TOKEN`: 1번 토큰, `ACCESS_CODE`: 접근 코드 (8자 이상 권장), `ANTHROPIC_API_KEY`: [Claude Console](https://platform.claude.com/settings/keys)에서 만든 API 키 (비워 두면 주제 제안은 예시로 동작).
4. 배포가 끝나면 `https://<서비스이름>.onrender.com` 에서 화면과 저장이 함께 동작합니다. 처음 저장할 때 접근 코드를 물어봅니다.
5. GitHub Pages 화면에서 쓰려면 `https://iamadreamhelper-netizen.github.io/lecture-design-studio/?api=https://<서비스이름>.onrender.com` 으로 한 번 엽니다.

참고: Render 무료 서버는 15분 동안 요청이 없으면 잠들고, 다음 요청 때 깨어나는 데 1분 가까이 걸릴 수 있습니다. `render.yaml`의 `buildFilter`가 `data/**` 변경을 배포 대상에서 빼므로, 저장할 때마다 서버가 다시 배포되지 않습니다.

### 서버 API
| 요청 | 내용 |
|---|---|
| `GET /api/health` | 연결 확인 (`claude`: API 키 연결 여부) |
| `POST /api/suggest` (`q`, `who`, `goal`) | Claude 주제·이론·검색어 제안 |
| `POST /api/feedback` · `GET /api/feedback` | 의견 저장 · 최근 100개 |
| `POST /api/materials` (`kind`: script, map, deck, keywords) | 자료 저장 |
| `POST /api/materials/hwpx` | HWPX 파일 저장 |
| `GET /api/materials` · `GET /api/materials/<kind>/<id>` | 목록 · 하나 받기 |

## 현재 한계 (시안)
- ② 자료 찾기는 실제 검색입니다. OpenAlex(무료, 키 없이 브라우저에서 바로)로 국외 논문·국내 한국어 논문·책을 찾습니다. 서버에 `KCI_API_KEY`(KCI 오픈API 무료 키)를 넣으면 국내 논문은 KCI에서 찾습니다(KCI 응답 형식은 실제 키로 아직 시험하지 않음). OpenAlex 무료 키는 Render 환경변수 `OPENALEX_API_KEY`에 넣으면 서버를 거쳐 검색하고(어느 기기에서나), 화면의 '검색 설정'에 넣으면 그 브라우저에서만 씁니다. 자료는 질문과의 관련(높음·보통·낮음)을 1순위, 피인용을 2순위로 정렬합니다. ③ 책은 국외 OpenAlex·Open Library(키 없음), 국내는 서버에 `ALADIN_TTB_KEY`(알라딘 무료 키)가 있으면 알라딘에서 찾습니다. ③ 키워드는 '선택한 자료로 키워드 받기'를 누르면 선택한 자료의 키워드로 기본 후보를 만들고, 'Claude에게 키워드 받기'로 반자동(서버에 ANTHROPIC_API_KEY가 있으면 자동) 후보를 받습니다. Claude 연결은 ① 주제 제안만 되어 있습니다. 서버에 API 키가 있으면 자동, 없으면 반자동(요청문 복사 → claude.ai에 붙여 넣기 → 답을 '제안 붙여넣기' 칸에 넣기)으로 동작합니다.
- 접근 제한은 공유 접근 코드 하나입니다. 사용자별 로그인은 아직 없습니다.
- PPT 내보내기는 구현 단계(pptxgenjs)에서 연결합니다.
- HWPX는 최소 골격으로 만들며, 한글 프로그램에서의 열림 확인이 필요합니다.

## 구성
- `index.html`: 앱 전체 (Preact + htm)
- `server/server.js`: 저장 서버 (외부 패키지 없음)
- `data/`: 의견과 만든 자료 저장 폴더
- `vendor/htm-preact.js`: htm 3.1.1 standalone (Preact 포함, Apache-2.0)
