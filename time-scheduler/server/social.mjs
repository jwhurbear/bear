import { randomUUID } from "node:crypto";
import { emailKey, planOwner } from "./auth.mjs";
import { sql } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { loadPlan, planTypes } from "./plan.mjs";

const EMAIL = /^[^\s@,;:<>"]+@[^\s@,;:<>"]+\.[^\s@,;:<>"]+$/;
const MAX_SHARES = 500;
const MAX_SHARES_PER_DAY = 100;
// An invitation belongs to the address until someone signed in with that address answers it.
const TO_ME = "(s.member_id = $1 or (s.member_id is null and s.stage = $2 and s.email_key = $3))";
const me = (user) => [user.id, user.stage, user.email_key];

export const dmThread = (a, b) => `dm:${[a, b].sort().join(":")}`;

function findItem(store, id) {
  const block = store.blocks.find((item) => item.id === id);
  if (block) return { ...block, kind: "block" };
  const event = store.events.find((item) => item.id === id);
  return event ? { ...event, kind: "event" } : null;
}

async function unreadCounts(user, rooms, itemThreads) {
  const rows = await sql(
    `select m.thread, count(*) as total,
       count(*) filter (where m.id > coalesce(r.last_id, 0) and m.author_id <> $1) as unread
     from messages m left join thread_reads r on r.thread = m.thread and r.user_id = $1
     where m.thread = any($2::text[]) or m.thread like $3
     group by m.thread`,
    [user.id, [...rooms, ...itemThreads], `item:${user.id}:%`],
  );
  return Object.fromEntries(rows.map((row) => [row.thread, { total: Number(row.total), unread: Number(row.unread) }]));
}

/** Everything the signed-in user shares or was invited to. */
export async function overview(user) {
  const received = await sql(
    `select s.id, s.kind, s.item_id, s.status, s.member_id, s.owner_id, u.name, u.email
     from shares s join users u on u.id = s.owner_id
     where ${TO_ME} order by s.created_at desc limit 500`,
    me(user),
  );
  const sent = await sql(
    `select s.id, s.kind, s.item_id, s.status, s.email, s.member_id, u.name
     from shares s left join users u on u.id = s.member_id
     where s.owner_id = $1 order by s.created_at`,
    [user.id],
  );

  const owners = [...new Set(received.filter((share) => share.kind === "item").map((share) => share.owner_id))];
  const plans = new Map(
    await Promise.all(
      owners.map(async (id) => [id, (await loadPlan(planOwner({ id, stage: user.stage }))).store]),
    ),
  );
  const invites = received
    .map((share) => ({
      id: share.id,
      kind: share.kind,
      status: share.status,
      owner: { id: share.owner_id, name: share.name, email: share.email },
      item: share.kind === "item" ? findItem(plans.get(share.owner_id), share.item_id) : null,
    }))
    .filter((share) => share.kind === "plan" || share.item);

  const people = new Map();
  for (const share of received) if (share.member_id) people.set(share.owner_id, share.name);
  for (const share of sent) if (share.member_id) people.set(share.member_id, share.name);
  const rooms = [];
  if (sent.some((share) => share.kind === "plan" && share.status === "yes")) {
    rooms.push({ thread: `plan:${user.id}`, kind: "plan", title: "내 계획표 채팅방" });
  }
  for (const share of received) {
    if (share.kind === "plan" && share.status === "yes") {
      rooms.push({ thread: `plan:${share.owner_id}`, kind: "plan", title: `${share.name}님의 계획표 채팅방` });
    }
  }
  for (const [id, name] of people) rooms.push({ thread: dmThread(user.id, id), kind: "dm", title: name, personId: id });

  const itemThreads = invites.filter((share) => share.item).map((share) => `item:${share.owner.id}:${share.item.id}`);
  const shownItems = invites.flatMap((share) => (share.item ? [share.item] : []));
  return {
    invites,
    sent: sent.map((share) => ({
      id: share.id,
      kind: share.kind,
      itemId: share.item_id,
      email: share.email,
      name: share.name ?? "",
      status: share.status,
    })),
    rooms,
    counts: await unreadCounts(user, rooms.map((room) => room.thread), itemThreads),
    types: planTypes({ blocks: shownItems, events: [] }),
  };
}

export async function invite(user, body) {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (email.length > 254 || !EMAIL.test(email)) throw new HttpError(400, "메일 주소를 확인해 주세요.");
  const key = emailKey(email);
  if (key === user.email_key) throw new HttpError(400, "내 메일 주소는 초대할 수 없습니다.");
  const kind = body.kind === "plan" ? "plan" : "item";
  const itemId = kind === "item" && typeof body.itemId === "string" ? body.itemId : "";
  if (kind === "item" && !findItem((await loadPlan(planOwner(user))).store, itemId)) {
    throw new HttpError(404, "저장된 일정을 찾지 못했습니다. 일정을 먼저 저장해 주세요.");
  }
  const [count] = await sql(
    `select count(*) as total, count(*) filter (where created_at > now() - interval '1 day') as today
     from shares where owner_id = $1`,
    [user.id],
  );
  if (Number(count.total) >= MAX_SHARES || Number(count.today) >= MAX_SHARES_PER_DAY) {
    throw new HttpError(429, "초대를 너무 많이 보냈습니다. 내일 다시 시도해 주세요.");
  }
  const added = await sql(
    `insert into shares (id, stage, owner_id, kind, item_id, email, email_key) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (owner_id, kind, item_id, email_key) do nothing returning id`,
    [randomUUID(), user.stage, user.id, kind, itemId, email, key],
  );
  if (!added.length) throw new HttpError(409, "이미 초대한 메일 주소입니다.");
}

export async function respond(user, body) {
  const allowed = body.status === "yes" ? ["item", "plan"] : ["maybe", "no"].includes(body.status) ? ["item"] : [];
  const changed = await sql(
    `update shares s set status = $4, member_id = $1
     where ${TO_ME} and s.id = $5 and s.kind = any($6::text[]) returning s.id`,
    [...me(user), String(body.status), String(body.id), allowed],
  );
  if (!changed.length) throw new HttpError(404, "초대를 찾지 못했습니다.");
}

/** Removes an invitation: the owner withdraws it, or the invited person turns it down or leaves. */
export async function removeShare(user, body) {
  const removed = await sql(`delete from shares s where (${TO_ME} or s.owner_id = $1) and s.id = $4 returning s.id`, [
    ...me(user),
    String(body.id),
  ]);
  if (!removed.length) throw new HttpError(404, "초대를 찾지 못했습니다.");
}

export async function disconnect(user, body) {
  await sql(
    "delete from shares where (owner_id = $1 and member_id = $2) or (owner_id = $2 and member_id = $1)",
    [user.id, String(body.personId)],
  );
}

async function hasPlanAccess(user, ownerId) {
  const rows = await sql(
    "select 1 from shares where owner_id = $1 and member_id = $2 and kind = 'plan' and status = 'yes'",
    [ownerId, user.id],
  );
  return rows.length > 0;
}

/** Another person's whole plan, for someone who accepted an invitation to it. */
export async function sharedPlan(user, ownerId) {
  if (!(await hasPlanAccess(user, ownerId))) throw new HttpError(404, "볼 수 있는 계획표가 아닙니다.");
  const [owner] = await sql("select id, stage, name from users where id = $1", [ownerId]);
  const { store } = await loadPlan(planOwner(owner));
  return { owner: { id: owner.id, name: owner.name }, store };
}

/** Throws unless the user may read and write in the thread. Returns whether they may remove others' messages. */
export async function requireThread(user, thread) {
  const [, kind, first, rest] = /^(item|plan|dm):([0-9a-f-]{36})(?::(.{1,80}))?$/s.exec(String(thread)) ?? [];
  let allowed = false;
  if (kind === "dm" && rest && (first === user.id || rest === user.id) && thread === dmThread(first, rest)) {
    const rows = await sql(
      "select 1 from shares where (owner_id = $1 and member_id = $2) or (owner_id = $2 and member_id = $1) limit 1",
      [first, rest],
    );
    allowed = rows.length > 0;
  } else if (kind === "plan" && !rest) {
    allowed = first === user.id || (await hasPlanAccess(user, first));
  } else if (kind === "item" && rest) {
    if (first === user.id) {
      allowed = Boolean(findItem((await loadPlan(planOwner(user))).store, rest));
    } else {
      const rows = await sql(
        `select 1 from shares s where ${TO_ME} and s.owner_id = $4 and s.kind = 'item' and s.item_id = $5`,
        [...me(user), first, rest],
      );
      allowed = rows.length > 0 || (await hasPlanAccess(user, first));
    }
  }
  if (!allowed) throw new HttpError(404, "볼 수 있는 대화가 아닙니다.");
  return { moderator: kind !== "dm" && first === user.id };
}
