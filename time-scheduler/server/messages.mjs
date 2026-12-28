import { sql } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { requireThread } from "./social.mjs";

const SHOWN = 200;
const MAX_BODY = 1000;
const MAX_PER_MINUTE = 20;

/** The latest messages, oldest first. Reading a thread marks it read. */
export async function listMessages(user, thread) {
  const { moderator } = await requireThread(user, thread);
  const rows = await sql(
    `select m.id, m.author_id, u.name, m.body, m.created_at from messages m join users u on u.id = m.author_id
     where m.thread = $1 order by m.id desc limit ${SHOWN}`,
    [thread],
  );
  if (rows.length) {
    await sql(
      `insert into thread_reads (user_id, thread, last_id) values ($1, $2, $3)
       on conflict (user_id, thread) do update set last_id = greatest(thread_reads.last_id, excluded.last_id)`,
      [user.id, thread, rows[0].id],
    );
  }
  return rows.reverse().map((row) => ({
    id: String(row.id),
    author: row.name,
    mine: row.author_id === user.id,
    removable: moderator || row.author_id === user.id,
    body: row.body,
    at: new Date(row.created_at).toISOString(),
  }));
}

export async function postMessage(user, body) {
  await requireThread(user, body.thread);
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) throw new HttpError(400, "내용을 입력해 주세요.");
  if (text.length > MAX_BODY) throw new HttpError(400, `${MAX_BODY}자까지 쓸 수 있습니다.`);
  const [recent] = await sql(
    "select count(*) as n from messages where author_id = $1 and created_at > now() - interval '1 minute'",
    [user.id],
  );
  if (Number(recent.n) >= MAX_PER_MINUTE) throw new HttpError(429, "너무 빨리 보내고 있습니다. 잠시 뒤 다시 시도해 주세요.");
  await sql("insert into messages (thread, author_id, body) values ($1, $2, $3)", [body.thread, user.id, text]);
}

export async function removeMessage(user, body) {
  const id = /^\d{1,18}$/.test(String(body.id)) ? String(body.id) : "0";
  const [message] = await sql("select thread, author_id from messages where id = $1", [id]);
  if (!message) throw new HttpError(404, "메시지를 찾지 못했습니다.");
  const { moderator } = await requireThread(user, message.thread);
  if (!moderator && message.author_id !== user.id) throw new HttpError(403, "내가 쓴 메시지만 지울 수 있습니다.");
  await sql("delete from messages where id = $1", [id]);
}
