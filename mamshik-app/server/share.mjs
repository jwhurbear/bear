import { randomUUID } from "node:crypto";
import { sql } from "./db.mjs";

const NICK_MAX = 20;
const TITLE_MAX = 80;
const AGE_MAX = 40;
const TEXT_MAX = 2000;
const ALLERGY_MAX = 400;
const COMMENT_MAX = 400;
const PHOTO_MAX = 350_000;

function clip(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function clipMultiline(value, max) {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);
}

function sniffImage(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return "";
}

function decodePhoto(photo) {
  if (!photo) return { mime: null, bytes: null };
  const raw = String(photo);
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    const err = new Error("사진은 JPEG, PNG, WEBP만 올릴 수 있어요");
    err.status = 400;
    throw err;
  }
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length === 0 || bytes.length > PHOTO_MAX) {
    const err = new Error("사진은 350KB 이하로 올려 주세요");
    err.status = 400;
    throw err;
  }
  const mime = sniffImage(bytes);
  if (!mime) {
    const err = new Error("사진 파일을 확인하지 못했어요");
    err.status = 400;
    throw err;
  }
  return { mime, bytes };
}

function rowToRecipe(row, commentCount = 0) {
  return {
    id: row.id,
    nickname: row.nickname,
    title: row.title,
    ageNote: row.age_note,
    ingredients: row.ingredients,
    steps: row.steps,
    allergyNotes: row.allergy_notes,
    hasPhoto: Boolean(row.photo_mime),
    createdAt: row.created_at,
    commentCount: Number(commentCount),
  };
}

export async function listSharedRecipes() {
  const rows = await sql(
    `select r.id, r.nickname, r.title, r.age_note, r.ingredients, r.steps, r.allergy_notes,
            r.photo_mime, r.created_at, count(c.id)::int as comment_count
     from shared_recipes r
     left join shared_comments c on c.recipe_id = r.id
     group by r.id
     order by r.created_at desc
     limit 100`,
  );
  return rows.map((row) => rowToRecipe(row, row.comment_count));
}

export async function getSharedRecipe(id) {
  const rows = await sql(
    `select id, nickname, title, age_note, ingredients, steps, allergy_notes, photo_mime, created_at
     from shared_recipes where id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  const comments = await sql(
    `select id, nickname, body, created_at from shared_comments
     where recipe_id = $1 order by created_at asc limit 200`,
    [id],
  );
  return {
    ...rowToRecipe(rows[0], comments.length),
    comments: comments.map((c) => ({
      id: c.id,
      nickname: c.nickname,
      body: c.body,
      createdAt: c.created_at,
    })),
  };
}

export async function getSharedPhoto(id) {
  const rows = await sql(
    "select photo_mime, photo_bytes from shared_recipes where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row?.photo_mime || !row.photo_bytes) return null;
  const bytes = Buffer.isBuffer(row.photo_bytes)
    ? row.photo_bytes
    : Buffer.from(row.photo_bytes);
  return { mime: row.photo_mime, bytes };
}

export async function createSharedRecipe(input) {
  const nickname = clip(input.nickname, NICK_MAX);
  const title = clip(input.title, TITLE_MAX);
  const ageNote = clip(input.ageNote, AGE_MAX);
  const ingredients = clipMultiline(input.ingredients, TEXT_MAX);
  const steps = clipMultiline(input.steps, TEXT_MAX);
  const allergyNotes = clipMultiline(input.allergyNotes, ALLERGY_MAX);
  if (!nickname || !title || !ingredients || !steps) {
    const err = new Error("닉네임, 제목, 재료, 만드는 법을 적어 주세요");
    err.status = 400;
    throw err;
  }
  const photo = decodePhoto(input.photo);
  const id = randomUUID();
  await sql(
    `insert into shared_recipes
      (id, nickname, title, age_note, ingredients, steps, allergy_notes, photo_mime, photo_bytes)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, nickname, title, ageNote, ingredients, steps, allergyNotes, photo.mime, photo.bytes],
  );
  return getSharedRecipe(id);
}

export async function addSharedComment(recipeId, input) {
  const nickname = clip(input.nickname, NICK_MAX);
  const body = clipMultiline(input.body, COMMENT_MAX);
  if (!nickname || !body) {
    const err = new Error("닉네임과 댓글을 적어 주세요");
    err.status = 400;
    throw err;
  }
  const exists = await sql("select id from shared_recipes where id = $1", [recipeId]);
  if (!exists[0]) {
    const err = new Error("레시피를 찾지 못했어요");
    err.status = 404;
    throw err;
  }
  const id = randomUUID();
  await sql(
    "insert into shared_comments (id, recipe_id, nickname, body) values ($1, $2, $3, $4)",
    [id, recipeId, nickname, body],
  );
  return getSharedRecipe(recipeId);
}
