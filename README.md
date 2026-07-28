# 개인 AI 비서

내 문서(지식베이스)를 근거로 답하는 개인용 AI 챗봇입니다. Next.js + Claude API로 만들어졌고, Vercel에 무료~저비용으로 배포할 수 있습니다.

## 구조

- `src/app/page.tsx` — 채팅 UI (스트리밍 응답)
- `src/app/api/chat/route.ts` — Claude API 호출 백엔드
- `src/lib/rag.ts` — `knowledge/` 폴더 문서를 검색해 답변 근거로 주입하는 RAG 모듈 (외부 임베딩 API 불필요, TF-IDF 기반)
- `knowledge/` — 챗봇이 참고할 내 문서를 넣는 폴더 (`.md`, `.txt`)

## 1. 로컬에서 실행하기

```bash
npm install
cp .env.local.example .env.local
# .env.local을 열어 ANTHROPIC_API_KEY 값을 채운다
npm run dev
```

브라우저에서 http://localhost:3000 접속.

API 키가 없다면 https://console.anthropic.com/ 에서 발급받는다.

## 2. 내 지식베이스(문서) 추가하기

`knowledge/` 폴더에 `.md` 또는 `.txt` 파일을 넣으면 자동으로 색인되어, 질문과 관련 있을 때 답변 근거로 사용됩니다.

- 파일당 하나의 주제를 담는 것을 권장 (예: `가격표.md`, `자주하는질문.md`, `상담_스크립트.md`)
- 파일을 추가/수정한 뒤에는 로컬은 저장만 하면 즉시 반영, 배포 환경은 재배포해야 반영됩니다.
- 예시 파일(`knowledge/intro.md`)은 삭제하고 실제 문서로 교체하세요.

## 3. Vercel에 배포하기 (무료~저비용, 외부 URL 확보)

### 방법 A — GitHub 연동 (권장)

1. 이 저장소를 GitHub에 올린다 (아래 "GitHub에 올리기" 참고).
2. https://vercel.com/new 에서 GitHub 저장소를 import한다.
3. 배포 설정 화면에서 **Environment Variables**에 `ANTHROPIC_API_KEY`를 추가한다 (Console에서 발급받은 값).
4. Deploy 클릭 → 몇 분 내로 `https://<프로젝트명>.vercel.app` 링크가 생성된다.
5. 이후 GitHub에 push할 때마다 자동으로 재배포된다 (지식베이스 문서 업데이트도 이 방식으로 반영).

### 방법 B — Vercel CLI

```bash
npm install -g vercel
vercel login
vercel            # 최초 배포 (질문에 답하면서 진행)
vercel env add ANTHROPIC_API_KEY production
vercel --prod     # 프로덕션 배포
```

### GitHub에 올리기

```bash
git add -A
git commit -m "Initial commit"
gh repo create personal-ai-assistant --private --source=. --push
# 또는: GitHub에서 빈 저장소를 만든 뒤
# git remote add origin <repo-url> && git push -u origin main
```

## 4. 비용

- **호스팅(Vercel)**: 개인 사용량 기준 무료 티어로 충분합니다.
- **Claude API**: 사용한 토큰만큼만 과금됩니다 (기본 모델: Claude Opus 5). 비용을 낮추려면 `.env.local`(또는 Vercel 환경변수)에 `CHAT_MODEL=claude-sonnet-5` 또는 `CHAT_MODEL=claude-haiku-4-5`를 설정하세요.

## 5. 커스터마이징

- **페르소나/말투 변경**: `src/app/api/chat/route.ts`의 `BASE_SYSTEM_PROMPT`를 수정
- **답변 근거 자료 개수**: `src/lib/rag.ts`의 `TOP_K` 값을 조정 (기본 4개)
- **대화 기록 길이**: `route.ts`의 `MAX_HISTORY_MESSAGES` 조정 (기본 20개 메시지)

## 보안 참고

- `ANTHROPIC_API_KEY`는 절대 커밋하지 마세요 (`.env.local`은 `.gitignore`에 포함되어 있음).
- 이 챗봇은 별도 인증 없이 누구나 접근 가능한 공개 URL이 됩니다. 개인정보나 민감한 지식베이스 문서를 올릴 경우, Vercel의 [Password Protection](https://vercel.com/docs/deployment-protection) 등으로 접근을 제한하는 것을 권장합니다.
