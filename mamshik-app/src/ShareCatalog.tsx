import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  FOOD_TYPES,
  FOOD_TYPE_LABEL,
  RECIPES,
} from "./data";
import type { ChildProfile, MealSlot, Recipe } from "./types";

const NICK_KEY = "haejulge-share-nickname";

type CatalogPane = "app" | "gov" | "share";

type GovListItem = {
  id: string;
  seq: string;
  name: string;
  method: string;
  dishType: string;
  calories: string;
  imageUrl: string;
  source: string;
  allergyTags: string[];
  allergyUncertain: boolean;
};

type GovRecipe = GovListItem & {
  weight: string;
  carbs: string;
  protein: string;
  fat: string;
  sodium: string;
  hashTag: string;
  ingredientsText: string;
  steps: { text: string; imageUrl: string }[];
  tip: string;
  imageSmallUrl: string;
  sourceService: string;
};

type GovStatus = {
  source: string;
  count: number;
  keyAccepted: boolean;
  sampleOnly: boolean;
  neededKey: string;
};

type SharedListItem = {
  id: string;
  nickname: string;
  title: string;
  ageNote: string;
  ingredients: string;
  steps: string;
  allergyNotes: string;
  hasPhoto: boolean;
  createdAt: string;
  commentCount: number;
};

type SharedRecipe = SharedListItem & {
  comments: { id: string; nickname: string; body: string; createdAt: string }[];
};

function readNickname() {
  try {
    return localStorage.getItem(NICK_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveNickname(value: string) {
  localStorage.setItem(NICK_KEY, value.trim().slice(0, 20));
}

async function readJson<T>(res: Response): Promise<T> {
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "요청을 처리하지 못했어요");
  return body;
}

function govImageSrc(url: string) {
  return url ? `/api/gov-image?src=${encodeURIComponent(url)}` : "";
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("사진을 읽지 못했어요"));
    reader.readAsDataURL(file);
  });
}

export function CatalogOverlay({
  child,
  foodType,
  onClose,
  onPickType,
  onOpenRecipe,
}: {
  child: ChildProfile;
  foodType?: string;
  onClose: () => void;
  onPickType: (foodType?: string) => void;
  onOpenRecipe: (recipeId: string, slot: MealSlot) => void;
}) {
  const [pane, setPane] = useState<CatalogPane>("app");
  const [govQuery, setGovQuery] = useState("");
  const [govRecipes, setGovRecipes] = useState<GovListItem[]>([]);
  const [govStatus, setGovStatus] = useState<GovStatus | null>(null);
  const [govError, setGovError] = useState("");
  const [govLoading, setGovLoading] = useState(false);
  const [govTried, setGovTried] = useState(false);
  const [govDetail, setGovDetail] = useState<GovRecipe | null>(null);
  const [shared, setShared] = useState<SharedListItem[]>([]);
  const [shareError, setShareError] = useState("");
  const [shareDetail, setShareDetail] = useState<SharedRecipe | null>(null);
  const [writing, setWriting] = useState(false);

  const recipes = RECIPES.filter((recipe) => {
    if (foodType && recipe.foodType !== foodType) return false;
    if (recipe.allergyTags.some((tag) => child.allergies.includes(tag))) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    if (pane !== "gov" || govTried) return;
    let cancelled = false;
    setGovLoading(true);
    const allergies = encodeURIComponent(child.allergies.join(","));
    fetch(`/api/gov-recipes?allergies=${allergies}`)
      .then((res) => readJson<{ status: GovStatus; recipes: GovListItem[] }>(res))
      .then((body) => {
        if (cancelled) return;
        setGovStatus(body.status);
        setGovRecipes(body.recipes);
        setGovError("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setGovError(error instanceof Error ? error.message : "정부 레시피를 불러오지 못했어요");
      })
      .finally(() => {
        if (!cancelled) {
          setGovLoading(false);
          setGovTried(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pane, child.allergies, govTried]);

  useEffect(() => {
    if (pane !== "share") return;
    let cancelled = false;
    fetch(`/api/shared-recipes?allergies=${encodeURIComponent(child.allergies.join(","))}`)
      .then((res) => readJson<{ recipes: SharedListItem[] }>(res))
      .then((body) => {
        if (!cancelled) {
          setShared(body.recipes);
          setShareError("");
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setShareError(error instanceof Error ? error.message : "나눔 레시피를 불러오지 못했어요");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pane, writing, shareDetail, child.allergies]);

  const filteredGov = useMemo(() => {
    const q = govQuery.trim();
    if (!q) return govRecipes;
    return govRecipes.filter(
      (recipe) =>
        recipe.name.includes(q) ||
        recipe.dishType.includes(q) ||
        recipe.method.includes(q),
    );
  }, [govQuery, govRecipes]);

  if (govDetail) {
    return (
      <GovDetail recipe={govDetail} onClose={() => setGovDetail(null)} />
    );
  }
  if (shareDetail) {
    return (
      <ShareDetail
        recipe={shareDetail}
        onClose={() => setShareDetail(null)}
        onUpdated={setShareDetail}
      />
    );
  }
  if (writing) {
    return (
      <ShareForm
        onClose={() => setWriting(false)}
        onSaved={(recipe) => {
          setWriting(false);
          setShareDetail(recipe);
        }}
      />
    );
  }

  return (
    <Overlay title="레시피 카탈로그" onClose={onClose}>
      <div className="chips" style={{ marginBottom: 12 }}>
        <button type="button" className={pane === "app" ? "on" : ""} onClick={() => setPane("app")}>
          앱 레시피
        </button>
        <button type="button" className={pane === "gov" ? "on" : ""} onClick={() => setPane("gov")}>
          식품안전나라
        </button>
        <button type="button" className={pane === "share" ? "on" : ""} onClick={() => setPane("share")}>
          나눔 레시피
        </button>
      </div>

      {pane === "app" && (
        <>
          <p className="lead">
            앱 안에 적어 둔 음식 유형과 레시피입니다. 외부 사이트에서 가져오지
            않습니다.
          </p>
          <div className="chips" style={{ margin: "12px 0" }}>
            <button
              type="button"
              className={!foodType ? "on" : ""}
              onClick={() => onPickType(undefined)}
            >
              전체
            </button>
            {FOOD_TYPES.map((type) => (
              <button
                key={type.id}
                type="button"
                className={foodType === type.id ? "on" : ""}
                onClick={() => onPickType(type.id)}
              >
                {type.name}
              </button>
            ))}
          </div>
          {child.allergies.length > 0 && (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              선택한 알레르기 제외: {child.allergies.join(", ")}
            </p>
          )}
          <div className="stack gap-8">
            {recipes.map((recipe: Recipe) => (
              <button
                key={recipe.id}
                type="button"
                className="card"
                style={{ textAlign: "left" }}
                onClick={() => onOpenRecipe(recipe.id, recipe.slot)}
              >
                <strong>{recipe.name}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {FOOD_TYPE_LABEL[recipe.foodType]} · 주재료{" "}
                  {recipe.mainIngredients.join(", ")} · {recipe.servings}인분 ·{" "}
                  {recipe.allergyTags.length
                    ? recipe.allergyTags.join(", ")
                    : "알레르기 태그 없음"}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {pane === "gov" && (
        <>
          <p className="lead">
            식품의약품안전처 식품안전나라 조리식품의 레시피 DB(COOKRCP01)입니다.
            출처는 식품안전나라이며, 문구는 공공데이터 원문을 그대로 보여 줍니다.
          </p>
          {govStatus?.sampleOnly && (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              지금은 공개 샘플 구간만 연결되어 있습니다. 앱 안 레시피 카탈로그는
              그대로 쓸 수 있습니다.
            </p>
          )}
          {child.allergies.length > 0 && (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              선택한 알레르기와 재료가 겹치거나 확인이 어려운 레시피는 빼 두었습니다:{" "}
              {child.allergies.join(", ")}
            </p>
          )}
          <div className="field" style={{ margin: "12px 0" }}>
            <label htmlFor="gov-search">이름·종류로 찾기</label>
            <input
              id="gov-search"
              value={govQuery}
              onChange={(e) => setGovQuery(e.target.value)}
              placeholder="예: 죽, 반찬"
            />
          </div>
          {govLoading && <p className="muted">불러오는 중이에요</p>}
          {govError && (
            <>
              <p className="muted">{govError}</p>
              <button
                className="btn btn-secondary btn-block"
                type="button"
                onClick={() => {
                  setGovTried(false);
                  setGovError("");
                }}
              >
                다시 불러오기
              </button>
            </>
          )}
          <div className="stack gap-8">
            {filteredGov.map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                className="card"
                style={{ textAlign: "left" }}
                onClick={() => {
                  void fetch(`/api/gov-recipes/${recipe.seq}`)
                    .then((res) => readJson<{ recipe: GovRecipe }>(res))
                    .then((body) => setGovDetail(body.recipe))
                    .catch((error: unknown) =>
                      setGovError(
                        error instanceof Error ? error.message : "레시피를 열지 못했어요",
                      ),
                    );
                }}
              >
                <strong>{recipe.name}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {recipe.dishType} · {recipe.method}
                  {recipe.calories ? ` · ${recipe.calories}kcal` : ""} · 출처{" "}
                  {recipe.source}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {pane === "share" && (
        <>
          <p className="lead">
            방문자가 올린 아이 레시피입니다. 로그인 없이 닉네임으로 올리고 댓글을
            남길 수 있습니다.
          </p>
          <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={() => setWriting(true)}
          >
            아이 레시피 올리기
          </button>
          {shareError && <p className="muted">{shareError}</p>}
          <div className="stack gap-8" style={{ marginTop: 12 }}>
            {shared.length === 0 && !shareError && (
              <p className="muted">아직 올라온 레시피가 없어요.</p>
            )}
            {shared.map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                className="card"
                style={{ textAlign: "left" }}
                onClick={() => {
                  void fetch(`/api/shared-recipes/${recipe.id}`)
                    .then((res) => readJson<{ recipe: SharedRecipe }>(res))
                    .then((body) => setShareDetail(body.recipe))
                    .catch((error: unknown) =>
                      setShareError(
                        error instanceof Error ? error.message : "레시피를 열지 못했어요",
                      ),
                    );
                }}
              >
                <strong>{recipe.title}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {recipe.nickname}
                  {recipe.ageNote ? ` · ${recipe.ageNote}` : ""} · 댓글{" "}
                  {recipe.commentCount}
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </Overlay>
  );
}

function GovDetail({
  recipe,
  onClose,
}: {
  recipe: GovRecipe;
  onClose: () => void;
}) {
  return (
    <Overlay title="식품안전나라 레시피" onClose={onClose}>
      <p className="credit">출처 · {recipe.source} · COOKRCP01</p>
      {(recipe.imageUrl || recipe.imageSmallUrl) && (
        <img
          className="detail-photo"
          src={govImageSrc(recipe.imageUrl || recipe.imageSmallUrl)}
          alt={recipe.name}
        />
      )}
      <h1 className="h1" style={{ fontFamily: "var(--font-brand)", fontSize: "1.8rem" }}>
        {recipe.name}
      </h1>
      <p className="lead">
        {recipe.dishType} · {recipe.method}
        {recipe.weight ? ` · ${recipe.weight}` : ""}
      </p>
      <div className="card">
        <h2 className="h2">영양</h2>
        <p className="muted" style={{ margin: 0 }}>
          열량 {recipe.calories || "-"}kcal · 탄수화물 {recipe.carbs || "-"}g · 단백질{" "}
          {recipe.protein || "-"}g · 지방 {recipe.fat || "-"}g · 나트륨{" "}
          {recipe.sodium || "-"}mg
        </p>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <h2 className="h2">재료</h2>
        <p className="gov-pre">{recipe.ingredientsText}</p>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <h2 className="h2">만드는 법</h2>
        <div className="stack gap-8">
          {recipe.steps.map((step) => (
            <div key={step.text}>
              <p className="gov-pre">{step.text}</p>
              {step.imageUrl && (
                <img className="step-photo" src={govImageSrc(step.imageUrl)} alt="" />
              )}
            </div>
          ))}
        </div>
        {recipe.tip && <p className="gov-pre">{recipe.tip}</p>}
      </div>
      <p className="credit" style={{ marginTop: 12 }}>
        이 레시피의 출처는 식품안전나라입니다. 앱이 조리 문구를 새로 쓰지 않습니다.
      </p>
    </Overlay>
  );
}

function ShareForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (recipe: SharedRecipe) => void;
}) {
  const [nickname, setNickname] = useState(readNickname);
  const [title, setTitle] = useState("");
  const [ageNote, setAgeNote] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [steps, setSteps] = useState("");
  const [allergyNotes, setAllergyNotes] = useState("");
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <Overlay title="아이 레시피 올리기" onClose={onClose}>
      <div className="stack gap-12">
        <div className="field">
          <label htmlFor="share-nick">닉네임</label>
          <input
            id="share-nick"
            value={nickname}
            maxLength={20}
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-title">제목</label>
          <input
            id="share-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-age">아이 나이 메모</label>
          <input
            id="share-age"
            value={ageNote}
            maxLength={40}
            placeholder="예: 초2"
            onChange={(e) => setAgeNote(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-ings">재료</label>
          <textarea
            id="share-ings"
            value={ingredients}
            rows={4}
            onChange={(e) => setIngredients(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-steps">만드는 법</label>
          <textarea
            id="share-steps"
            value={steps}
            rows={5}
            onChange={(e) => setSteps(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-allergy">알레르기 메모</label>
          <textarea
            id="share-allergy"
            value={allergyNotes}
            rows={2}
            onChange={(e) => setAllergyNotes(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="share-photo">사진 (선택)</label>
          <input
            id="share-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) {
                setPhoto("");
                return;
              }
              void fileToDataUrl(file).then(setPhoto).catch(() => setError("사진을 읽지 못했어요"));
            }}
          />
        </div>
        {error && <p className="muted">{error}</p>}
        <button
          className="btn btn-primary btn-block"
          type="button"
          disabled={saving}
          onClick={() => {
            setSaving(true);
            saveNickname(nickname);
            void fetch("/api/shared-recipes", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                nickname,
                title,
                ageNote,
                ingredients,
                steps,
                allergyNotes,
                photo: photo || undefined,
              }),
            })
              .then((res) => readJson<{ recipe: SharedRecipe }>(res))
              .then((body) => onSaved(body.recipe))
              .catch((err: unknown) =>
                setError(err instanceof Error ? err.message : "올리지 못했어요"),
              )
              .finally(() => setSaving(false));
          }}
        >
          나눔 목록에 올리기
        </button>
      </div>
    </Overlay>
  );
}

function ShareDetail({
  recipe,
  onClose,
  onUpdated,
}: {
  recipe: SharedRecipe;
  onClose: () => void;
  onUpdated: (recipe: SharedRecipe) => void;
}) {
  const [nickname, setNickname] = useState(readNickname);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");

  return (
    <Overlay title="나눔 레시피" onClose={onClose}>
      <p className="muted">
        {recipe.nickname}
        {recipe.ageNote ? ` · ${recipe.ageNote}` : ""}
      </p>
      <h1 className="h1" style={{ fontFamily: "var(--font-brand)", fontSize: "1.8rem" }}>
        {recipe.title}
      </h1>
      {recipe.hasPhoto && (
        <img
          className="detail-photo"
          src={`/api/shared-recipes/${recipe.id}/photo`}
          alt={recipe.title}
        />
      )}
      <div className="card">
        <h2 className="h2">재료</h2>
        <p className="gov-pre">{recipe.ingredients}</p>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <h2 className="h2">만드는 법</h2>
        <p className="gov-pre">{recipe.steps}</p>
      </div>
      {recipe.allergyNotes && (
        <div className="card" style={{ marginTop: 10 }}>
          <h2 className="h2">알레르기 메모</h2>
          <p className="gov-pre">{recipe.allergyNotes}</p>
        </div>
      )}
      <div className="card" style={{ marginTop: 10 }}>
        <h2 className="h2">댓글</h2>
        {recipe.comments.length === 0 && <p className="muted">아직 댓글이 없어요.</p>}
        {recipe.comments.map((comment) => (
          <div key={comment.id} className="list-item">
            <span>
              <strong>{comment.nickname}</strong>
              <div className="muted">{comment.body}</div>
            </span>
          </div>
        ))}
        <div className="field" style={{ marginTop: 10 }}>
          <label htmlFor="comment-nick">닉네임</label>
          <input
            id="comment-nick"
            value={nickname}
            maxLength={20}
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>
        <div className="field" style={{ marginTop: 8 }}>
          <label htmlFor="comment-body">댓글</label>
          <textarea
            id="comment-body"
            value={body}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        {error && <p className="muted">{error}</p>}
        <button
          className="btn btn-secondary btn-block"
          type="button"
          style={{ marginTop: 8 }}
          onClick={() => {
            saveNickname(nickname);
            void fetch(`/api/shared-recipes/${recipe.id}/comments`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ nickname, body }),
            })
              .then((res) => readJson<{ recipe: SharedRecipe }>(res))
              .then((next) => {
                setBody("");
                setError("");
                onUpdated(next.recipe);
              })
              .catch((err: unknown) =>
                setError(err instanceof Error ? err.message : "댓글을 남기지 못했어요"),
              );
          }}
        >
          댓글 남기기
        </button>
      </div>
    </Overlay>
  );
}

function Overlay({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="overlay">
      <div className="topbar">
        <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>
          닫기
        </button>
        <strong>{title}</strong>
      </div>
      <div className="overlay-body">{children}</div>
    </div>
  );
}
