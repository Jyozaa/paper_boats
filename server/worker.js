import {
  MESSAGE_LIMIT,
  NOTE_LIMIT,
  PAPERS,
  REPORT_REASONS,
} from "../src/limits.js";
import {
  authorize,
  body,
  digest,
  hasModerator,
  HttpError,
  json,
  letterText,
  rateLimit,
  uuid,
  visitor,
} from "./security.js";

const day = 86400000;
const publicColumns = "id, paper, created";
const operatorConfigured = (env) =>
  hasModerator(env) && (env.LOCAL === "1" || env.RATE_SECRET?.length >= 32);
const boundedDays = (value, fallback) =>
  Math.max(1, Math.min(365, Number(value) || fallback));
const gone = () => {
  throw new HttpError(404, "This boat is no longer available.");
};

async function cleanup(env, now) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM boats WHERE expires <= ?").bind(now),
    env.DB.prepare("DELETE FROM rate WHERE window < ?").bind(now - day),
    env.DB.prepare("DELETE FROM reports WHERE created < ?").bind(
      now - boundedDays(env.REPORT_DAYS, 30) * day,
    ),
  ]);
}

async function admin(request, env, path, now) {
  if (!(await authorize(request, env)))
    throw new HttpError(401, "Moderator authorization required.");
  if (request.method === "GET" && path === "admin") {
    const [pending, reported, notes, setting] = await env.DB.batch([
      env.DB.prepare(
        "SELECT id, body, paper, created FROM boats WHERE status = 'pending' AND expires > ? ORDER BY created LIMIT 60",
      ).bind(now),
      env.DB.prepare(
        `SELECT b.id, b.body, r.reason, r.created,
          (SELECT json_group_array(json_object('id', n.id, 'body', n.body))
           FROM notes n WHERE n.boat = b.id AND n.status = 'approved') AS published_notes
         FROM reports r JOIN boats b ON b.id = r.boat WHERE b.expires > ? ORDER BY r.created LIMIT 60`,
      ).bind(now),
      env.DB.prepare(
        "SELECT n.id, n.boat, n.body, n.created FROM notes n JOIN boats b ON b.id = n.boat WHERE n.status = 'pending' AND b.status = 'approved' AND b.expires > ? ORDER BY n.created LIMIT 60",
      ).bind(now),
      env.DB.prepare("SELECT value FROM settings WHERE key = 'paused'"),
    ]);
    return json({
      pending: pending.results,
      reported: reported.results.map(({ published_notes, ...report }) => ({
        ...report,
        publishedNotes: JSON.parse(published_notes),
      })),
      notes: notes.results,
      paused: Boolean(setting.results[0]?.value),
    });
  }

  if (request.method !== "POST" || path !== "admin") gone();
  const { action, id } = await body(request);
  if (action === "pause" || action === "resume") {
    await env.DB.prepare(
      "INSERT INTO settings VALUES ('paused', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
      .bind(action === "pause" ? 1 : 0)
      .run();
    return json({ ok: true });
  }
  if (action === "cleanup") {
    await cleanup(env, now);
    return json({ ok: true });
  }
  if (typeof id !== "string" || !uuid.test(id)) gone();
  const actions = {
    approve: () =>
      env.DB.prepare(
        "UPDATE boats SET status = 'approved', expires = ? WHERE id = ? AND status = 'pending' AND expires > ?",
      ).bind(now + boundedDays(env.PUBLISHED_DAYS, 180) * day, id, now),
    reject: () =>
      env.DB.prepare(
        "UPDATE boats SET status = 'rejected', body = '', expires = ? WHERE id = ? AND status = 'pending' AND expires > ?",
      ).bind(now + 14 * day, id, now),
    remove: () => env.DB.prepare("DELETE FROM boats WHERE id = ?").bind(id),
    dismiss: () =>
      env.DB.prepare("DELETE FROM reports WHERE boat = ?").bind(id),
    "approve-note": () =>
      env.DB.prepare(
        "UPDATE notes SET status = 'approved' WHERE id = ? AND status = 'pending'",
      ).bind(id),
    "remove-note": () =>
      env.DB.prepare("DELETE FROM notes WHERE id = ?").bind(id),
  };
  if (!Object.hasOwn(actions, action))
    throw new HttpError(400, "Unknown moderator action.");
  if (!(await actions[action]().run()).meta.changes) gone();
  return json({ ok: true });
}

async function listBoats(env, origin, now, owner) {
  const excluded = [
    ...new Set(
      (origin.searchParams.get("seen") || "")
        .slice(0, 1600)
        .split(",")
        .filter((id) => uuid.test(id)),
    ),
  ].slice(-36);
  const pivot = crypto.getRandomValues(new Uint32Array(1))[0];
  const skip = excluded.length
    ? `AND id NOT IN (${excluded.map(() => "?").join(",")})`
    : "";
  const page = (op) =>
    env.DB.prepare(
      `SELECT ${publicColumns} FROM boats WHERE status = 'approved' AND spread ${op} ? AND expires > ? AND owner != ? ${skip} ORDER BY spread LIMIT 18`,
    ).bind(pivot, now, owner, ...excluded);
  const [after, before] = await env.DB.batch([page(">="), page("<")]);
  return [...after.results, ...before.results].slice(0, 18);
}

async function submit(request, env, identity, now) {
  const input = await body(request);
  const text = letterText(input.body, MESSAGE_LIMIT);
  if (
    !PAPERS.includes(input.paper) ||
    typeof input.nonce !== "string" ||
    !uuid.test(input.nonce)
  ) {
    throw new HttpError(
      422,
      "Choose a paper and try folding the letter again.",
    );
  }
  if (!operatorConfigured(env))
    throw new HttpError(503, "New letters are paused for now.");
  const fingerprint = await digest(text.toLowerCase().replace(/\s+/gu, " "));
  const existing = await env.DB.prepare(
    "SELECT id, nonce, status, fingerprint, paper FROM boats WHERE owner = ? AND (nonce = ? OR fingerprint = ?) AND expires > ?",
  )
    .bind(identity.owner, input.nonce, fingerprint, now)
    .first();
  if (
    existing?.nonce === input.nonce &&
    existing.fingerprint === fingerprint &&
    existing.paper === input.paper
  ) {
    return json(
      { id: existing.id, status: existing.status },
      200,
      identity.headers,
    );
  }
  if (existing)
    throw new HttpError(
      409,
      "A copy of this letter is already with the ocean.",
    );
  await rateLimit(env, request, "letter", identity.owner, 4, 14, now);
  const id = crypto.randomUUID();
  const spread = crypto.getRandomValues(new Uint32Array(1))[0];
  const inserted = await env.DB.prepare(
    `INSERT INTO boats SELECT ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?
     WHERE COALESCE((SELECT value FROM settings WHERE key = 'paused'), 0) = 0
     ON CONFLICT DO NOTHING RETURNING id`,
  )
    .bind(
      id,
      identity.owner,
      input.nonce,
      fingerprint,
      text,
      input.paper,
      now,
      now + boundedDays(env.PENDING_DAYS, 30) * day,
      spread,
    )
    .first();
  if (!inserted) {
    const retry = await env.DB.prepare(
      "SELECT id, status FROM boats WHERE owner = ? AND nonce = ? AND fingerprint = ? AND paper = ? AND expires > ?",
    )
      .bind(identity.owner, input.nonce, fingerprint, input.paper, now)
      .first();
    if (retry) return json(retry, 200, identity.headers);
    const paused = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'paused'",
    ).first();
    if (paused?.value)
      throw new HttpError(503, "New letters are paused for now.");
    throw new HttpError(
      409,
      "A copy of this letter is already with the ocean.",
    );
  }
  return json({ id, status: "pending" }, 201, identity.headers);
}

async function boatAction(request, env, identity, id, action, now) {
  const { owner, headers } = identity;
  const { method } = request;
  if (method === "DELETE" && !action) {
    const result = await env.DB.prepare(
      "DELETE FROM boats WHERE id = ? AND owner = ?",
    )
      .bind(id, owner)
      .run();
    if (!result.meta.changes) gone();
    return json({ ok: true }, 200, headers);
  }
  const boat = await env.DB.prepare(
    `SELECT ${publicColumns}, body FROM boats WHERE id = ? AND status = 'approved' AND expires > ?`,
  )
    .bind(id, now)
    .first();
  if (!boat) gone();
  if (method === "GET" && !action) {
    if (env.ANNOTATIONS === "1") {
      const notes = await env.DB.prepare(
        "SELECT body FROM notes WHERE boat = ? AND status = 'approved' ORDER BY created",
      )
        .bind(id)
        .all();
      boat.notes = notes.results.map((note) => note.body);
    }
    return json(boat, 200, headers);
  }
  if (method !== "POST") gone();
  if (action === "report") {
    const { reason } = await body(request);
    if (!REPORT_REASONS.includes(reason))
      throw new HttpError(422, "Choose a reason for the report.");
    await rateLimit(env, request, "report", owner, 8, 24, now);
    await env.DB.prepare(
      "INSERT INTO reports SELECT id, ?, ?, ? FROM boats WHERE id = ? AND status = 'approved' AND expires > ? ON CONFLICT DO NOTHING",
    )
      .bind(owner, reason, now, id, now)
      .run();
    return json({ ok: true }, 200, headers);
  }
  if (action === "note" && env.ANNOTATIONS === "1" && operatorConfigured(env)) {
    const text = letterText((await body(request)).body, NOTE_LIMIT);
    await rateLimit(env, request, "note", owner, 4, 14, now);
    const result = await env.DB.prepare(
      `INSERT INTO notes SELECT ?, id, ?, ?, 'pending', ? FROM boats WHERE id = ? AND status = 'approved' AND expires > ?
      AND COALESCE((SELECT value FROM settings WHERE key = 'paused'), 0) = 0
      AND (SELECT COUNT(*) FROM notes WHERE boat = ?) < 3 ON CONFLICT DO NOTHING`,
    )
      .bind(crypto.randomUUID(), owner, text, now, id, now, id)
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        "This boat cannot carry another note right now.",
      );
    return json({ status: "pending" }, 201, headers);
  }
  gone();
}

export async function handle(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/"))
    return env.ASSETS?.fetch(request) ?? new Response(null, { status: 404 });
  const path = url.pathname.slice(5);
  const now = Date.now();
  try {
    if (path === "admin") return await admin(request, env, path, now);
    if (
      request.method !== "GET" &&
      (request.headers.get("Origin") !== (env.APP_ORIGIN || url.origin) ||
        request.headers.get("Sec-Fetch-Site") === "cross-site")
    )
      throw new HttpError(
        403,
        "Open the ocean directly before making changes.",
      );

    // A read-only visit never creates a cookie. The browser establishes ownership before its first write.
    if (request.method === "POST" && path === "session") {
      const identity = await visitor(request, env, url);
      if (!identity.existing)
        await rateLimit(env, request, "session", identity.owner, 1, 36, now);
      return json({ ok: true }, 200, identity.headers);
    }
    const identity = await visitor(request, env, url);
    identity.headers = {};
    if (request.method !== "GET" && !identity.existing)
      throw new HttpError(403, "Allow first-party cookies to change a letter.");
    if (request.method === "GET" && path === "boats") {
      const [boats, paused] = await Promise.all([
        listBoats(env, url, now, identity.owner),
        env.DB.prepare(
          "SELECT value FROM settings WHERE key = 'paused'",
        ).first(),
      ]);
      return json({
        boats,
        accepting: Boolean(operatorConfigured(env) && !paused?.value),
        annotations: env.ANNOTATIONS === "1",
      });
    }
    if (request.method === "POST" && path === "boats")
      return await submit(request, env, identity, now);
    if (request.method === "GET" && path === "kept") {
      const ids = [
        ...new Set(
          (url.searchParams.get("ids") || "")
            .slice(0, 1200)
            .split(",")
            .filter((id) => uuid.test(id)),
        ),
      ].slice(0, 30);
      if (!ids.length) return json({ letters: [] });
      const marks = ids.map(() => "?").join(",");
      const { results } = await env.DB.prepare(
        `SELECT ${publicColumns}, body FROM boats WHERE id IN (${marks}) AND status = 'approved' AND expires > ?`,
      )
        .bind(...ids, now)
        .all();
      return json({ letters: results });
    }
    if (request.method === "GET" && path === "mine") {
      if (!identity.existing) return json({ boats: [] });
      const { results } = await env.DB.prepare(
        "SELECT id, body, paper, created, status FROM boats WHERE owner = ? AND expires > ? ORDER BY created DESC LIMIT 100",
      )
        .bind(identity.owner, now)
        .all();
      return json({ boats: results });
    }
    const match = /^boats\/([^/]+)(?:\/(report|note))?$/.exec(path);
    if (match && uuid.test(match[1]))
      return await boatAction(request, env, identity, match[1], match[2], now);
    gone();
  } catch (error) {
    if (error instanceof HttpError)
      return json({ error: error.message }, error.status);
    console.error("Paper Boats request failed", error.name);
    return json(
      { error: "The ocean is out of reach for a moment. Please try again." },
      503,
    );
  }
}

export default {
  fetch: handle,
  scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env, Date.now()));
  },
};
