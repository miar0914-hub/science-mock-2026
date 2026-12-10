# 2026 겨울방학 방과후 통합과학 모의고사 기출풀이

수업 판서(`/teach.html`)와 학생 복습(`/index.html`)을 하나의 데이터로 함께 운영하는 정적 인터랙티브 웹앱입니다.

## 화면 구분
- **선생님 강의용**: `teach.html`
  - 학생용 OMR 채점 UI를 숨기고 **문제 + 넓은 판서 공간**에 집중
  - `문제 위 필기(Q)`로 지문·그림 위에 직접 밑줄/형광펜 표시 가능
  - 필요할 때만 `정답 공개(A)` 또는 `해설 보기(E)` 열기
- **학생 복습용**: `index.html` (기본 주소)
  - `①~⑤` 선택 및 즉시 채점, 오답·★별표 문항 모아보기, 해설 확인, 연습장 필기 지원
  - 우측 상단 버튼으로 강의용 ↔ 학생용 즉시 전환 가능

## 새 모의고사 회차 추가 방법 (1줄 명령)
1. 상위 폴더 `../기출 자료/`에 문제·해설 PDF 쌍을 넣습니다.
   - 예: `02. 2026. 09. 고2 모의고사 문제.pdf`, `02. 2026. 09. 고2 모의고사 해설.pdf`
2. `web/` 폴더에서 아래 명령을 실행합니다:
   ```powershell
   uv run --with pymupdf --with pillow python scripts/build_exam.py --prefix 02
   ```
3. `data/exams/`에 문항·해설 WebP 이미지와 `exam.json`/`exam.js`가 생성되고 `data/manifest.json`에 자동 등록됩니다.

## 배포 방법 (GitHub Pages / Cloudflare Pages)
- 이 `web/` 폴더 자체를 GitHub 저장소로 올리면 별도 빌드 과정 없이 바로 배포됩니다.
- **GitHub Pages (공개 저장소)**: 저장소 `Settings → Pages → Branch: main / root` 선택.
- **Cloudflare Pages (비공개 저장소 추천)**: GitHub에 Private 저장소로 올린 뒤 Cloudflare Pages에서 연결(Build command 비움, Output directory `/`).
- 향후 이미지 용량이 매우 커지면 `data/manifest.json`의 `"assetBaseUrl"` 값만 외부 스토리지 주소로 바꾸면 코드 수정 없이 연동됩니다.
