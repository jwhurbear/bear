# 해줄게 (mamshik-app)

초·중·고 가정용 식단·장보기·재고·조리 MVP. 화면은 Doc v1.0 클릭 프로토타입이고, 월간 식단·주간 장보기·입고·조리 차감은 같은 `localStorage` 재고를 씁니다.

## 실행

```bash
cd mamshik-app
npm install
npm run dev
```

프로덕션 확인:

```bash
npm run build
npm start
```

로컬 저장 키: `mamshik-mvp-v4-loop`

게시 호스트는 Vite 정적 빌드만 올리면 `/api/*`를 처리하지 않습니다. `api/` 함수와 `vercel.json` 재작성이 같은 서버 핸들러로 목록과 중첩 경로를 JSON으로 응답합니다. 목록은 `/api/gov-recipes`와 `/api/shared-recipes`이고, 상세는 `/api/gov-recipes/:seq`, `/api/shared-recipes/:id`, `/api/shared-recipes/:id/photo`, `/api/shared-recipes/:id/comments`입니다. 기본 식단의 메인 요리는 `/api/meal-picks`가 서버에서 고릅니다. 목록 주소에 `seq`나 `id`가 있어도 목록을 유지하고, 상세 경로의 값은 한 칸만 받습니다. 요청 URL이 이미 `/api/...`이면 클라이언트가 보낸 경로 헤더로 다른 API로 바꾸지 않습니다. COOKRCP01 인증키는 서버의 `FOODSAFETY_API_KEY`만 읽고, 키가 없으면 공개 샘플을 씁니다. 모델 키는 서버의 환경 변수만 읽고, 키가 없거나 모델 호출이 실패하면 기존 규칙으로 COOKRCP01 메인 요리를 고릅니다. 같은 방문자는 한 시간에 12번, 하루에 30번까지 모델을 부르고, 앱 전체는 한 시간에 60번, 하루에 200번까지 부릅니다. 한 요청은 최대 31일만 모델에 맡깁니다. 방문자는 서버가 발급한 `HttpOnly` 쿠키로 구분하고, `x-forwarded-for`나 `x-real-ip`는 쓰지 않습니다. 이 횟수는 앱 데이터베이스의 `meal_pick_model_hits`에 저장합니다. 게시 빌드의 `npm run build`가 `migrations/002_meal_pick_model_hits.sql`을 적용하고, 표가 없으면 서버가 같은 표를 만듭니다. 한도를 넘거나 요청 일수가 31일을 넘으면 모델을 부르지 않고 기존 규칙으로 COOKRCP01 메인 요리를 고릅니다. 모델 호출이 실패하면 `POST /api/meal-picks`는 `source: "rules"`, `reason: "model-failed"`와 함께 안전한 `detail`을 돌려줍니다. `detail`에는 OpenAI HTTP 상태와, 있으면 오류 `type` 또는 `code`만 넣습니다. 키, Authorization 헤더, 요청 본문, 원문 응답은 넣지 않습니다. 식단 탭은 이 `detail`만 보여 줍니다.

## 포함 화면

- 온보딩(동의 · 초·중·고 · 알레르기 · 월간 식단)
- 하단 4탭: 오늘 · 식단 · 장보기 · 냉장고
- 음식 유형·레시피 카탈로그와 알레르기·재고·식단을 보는 추천
- 식품안전나라 COOKRCP01 공공 레시피(서버에서만 `FOODSAFETY_API_KEY` 사용, 키가 없으면 공개 샘플, 출처 표시)
- 방문자 아이 레시피 나눔과 댓글(닉네임, Postgres/PGlite)
- 메뉴 변경, 구매 체크 후 입고, 조리 완료 차감, 사용량 수정·조리 취소
- 식단 탭에서 아침·점심·저녁을 고르고, 기본은 저녁. 세 끼를 모두 고르면 함께 표시
- 기본 월간 식단은 식품안전나라 COOKRCP01의 밥·일품·국&찌개만 쓰고, 사진과 조리 순서는 그 기록의 값을 보여 줍니다. 서버에 모델 키가 있으면 AI가 후보 중에서 고르고, 키가 없거나 호출이 실패하면 규칙으로 고릅니다
- 식단 탭 PDF: 고른 끼니의 월간 메뉴를 A4 PDF로 저장

카메라는 냉장고에서 촬영하거나 사진을 올리면, 브라우저 로컬 인식(바코드 + 포장 글자 OCR)이 확인 시트를 채웁니다. 농산물 무게·날짜, 읽히지 않은 칸은 직접 입력합니다. 비전 API 키는 사용하지 않습니다. 계정 동기화, 몰 결제, 서버 푸시는 미연동입니다.
