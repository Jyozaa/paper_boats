import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { sqliteBinding } from "../server/local.js";
import { handle } from "../server/worker.js";

const origin = "https://boats.example";
const moderatorToken = "test-only-moderator-token-not-for-deployment";
const rateSecret = "test-only-rate-limiter-key-not-for-deployment";

function client(env, token, address) {
  let cookie = "";
  return async (path, { method = "GET", body, headers: extras = {} } = {}) => {
    const headers = {
      Origin: origin,
      ...(cookie && { Cookie: cookie }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(address && { "CF-Connecting-IP": address }),
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...extras,
    };
    const response = await handle(
      new Request(origin + "/api/" + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
    );
    cookie = response.headers.get("Set-Cookie")?.split(";")[0] || cookie;
    return {
      status: response.status,
      payload: await response.json(),
      headers: response.headers,
    };
  };
}

async function fixture(t, options = {}) {
  const DB = await sqliteBinding();
  t.after(() => DB.close());
  const env = {
    DB,
    MODERATOR_TOKEN: moderatorToken,
    RATE_SECRET: rateSecret,
    ...options,
  };
  const a = client(env);
  const b = client(env);
  const admin = client(env, moderatorToken);
  return { DB, env, a, b, admin };
}

const post = (body) => ({ method: "POST", body });
const remove = { method: "DELETE" };
const letter = (body, paper = "ivory") => ({
  body,
  paper,
  nonce: crypto.randomUUID(),
});
const moderate = (admin, action, id) => admin("admin", post({ action, id }));

test("anonymous letter circulates only after approval and disappears after owner withdrawal", async (t) => {
  const { a, b, admin } = await fixture(t);
  const initial = await b("boats");
  assert.deepEqual(initial.payload.boats, []);
  assert.equal(initial.headers.get("set-cookie"), null);
  assert.equal(initial.payload.annotations, false);
  const session = await a("session", { method: "POST" });
  assert.match(
    session.headers.get("Set-Cookie"),
    /^__Host-paper-owner=[a-f0-9]{64};/,
  );
  assert.match(
    session.headers.get("Set-Cookie"),
    /HttpOnly.*SameSite=Strict.*Secure/,
  );
  const input = letter("The morning is quiet.");
  const result = await a("boats", post(input));
  assert.equal(result.status, 201);
  const { id } = result.payload;
  assert.equal(result.payload.status, "pending");
  assert.equal((await b(`boats/${id}`)).status, 404);
  assert.equal((await b("boats")).payload.boats.length, 0);
  assert.equal((await b("admin", post({ action: "approve", id }))).status, 401);
  assert.equal((await admin("admin")).payload.pending[0].id, id);
  assert.equal((await moderate(admin, "approve", id)).status, 200);
  assert.deepEqual(
    (await b("boats")).payload.boats.map((item) => item.id),
    [id],
  );
  assert.equal((await a("boats")).payload.boats.length, 0);
  assert.equal((await b(`boats?seen=${id}`)).payload.boats.length, 0);
  const firstRead = await b(`boats/${id}`);
  assert.equal(firstRead.payload.body, input.body);
  assert.equal(firstRead.payload.owner, undefined);
  assert.equal(firstRead.payload.nonce, undefined);
  assert.equal((await b(`boats/${id}`)).payload.id, id);
  await b("session", { method: "POST" });
  assert.equal((await b(`boats/${id}`, remove)).status, 404);
  assert.equal((await a("mine")).payload.boats[0].status, "approved");
  assert.equal((await a(`boats/${id}`, remove)).status, 200);
  assert.equal((await b(`boats/${id}`)).status, 404);
  assert.equal((await a("mine")).payload.boats.length, 0);
});

test("validation, replay, duplicate detection, throttling and origin checks", async (t) => {
  const { a, b, admin } = await fixture(t);
  assert.equal(
    (await a("boats", post(letter("A visitor without a session")))).status,
    403,
  );
  assert.equal(
    (
      await a("session", {
        method: "POST",
        headers: { Origin: "https://elsewhere.example" },
      })
    ).status,
    403,
  );
  await a("session", { method: "POST" });
  for (const value of [
    letter(" "),
    letter("x".repeat(421)),
    letter("Send a note to someone@example.com"),
    letter("Visit https://example.com"),
    letter("A".repeat(4400)),
    letter("Call +1 (212) 555-0123"),
    letter("Test", "glitter"),
  ]) {
    const result = await a("boats", post(value));
    assert.ok(
      [413, 422].includes(result.status),
      `Expected validation, received ${result.status}`,
    );
  }
  const input = letter("<b>These brackets are plain text.</b>");
  const results = await Promise.all([
    a("boats", post(input)),
    a("boats", post(input)),
  ]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 201]);
  assert.equal(results[0].payload.id, results[1].payload.id);
  assert.equal((await a("boats", post(letter(input.body)))).status, 409);
  assert.equal(
    (await a("boats", post({ ...input, paper: "blue" }))).status,
    409,
  );
  await b("session", { method: "POST" });
  for (let i = 0; i < 4; i++)
    assert.equal((await b("boats", post(letter("Letter " + i)))).status, 201);
  assert.equal(
    (await b("boats", post(letter("One more letter.")))).status,
    429,
  );
  assert.equal((await admin("admin")).payload.pending.length, 5);
});

test("reports and optional notes require review and cannot affect ownership", async (t) => {
  const { a, b, admin } = await fixture(t, { ANNOTATIONS: "1" });
  await a("session", { method: "POST" });
  await b("session", { method: "POST" });
  const {
    payload: { id },
  } = await a("boats", post(letter("The bakery is still warm.")));
  await moderate(admin, "approve", id);
  assert.equal(
    (await b(`boats/${id}/report`, post({ reason: "unknown" }))).status,
    422,
  );
  assert.equal(
    (await b(`boats/${id}/report`, post({ reason: "privacy" }))).status,
    200,
  );
  assert.equal(
    (await b(`boats/${id}/report`, post({ reason: "privacy" }))).status,
    200,
  );
  assert.equal((await admin("admin")).payload.reported.length, 1);
  assert.equal(
    (await b(`boats/${id}/note`, post({ body: "I can almost smell it." })))
      .status,
    201,
  );
  assert.equal(
    (await b(`boats/${id}/note`, post({ body: "A second note." }))).status,
    409,
  );
  assert.deepEqual((await a(`boats/${id}`)).payload.notes, []);
  const note = (await admin("admin")).payload.notes[0];
  await moderate(admin, "approve-note", note.id);
  assert.deepEqual((await a(`boats/${id}`)).payload.notes, [
    "I can almost smell it.",
  ]);
  await moderate(admin, "dismiss", id);
  assert.equal((await admin("admin")).payload.reported.length, 0);
  await moderate(admin, "remove", id);
  assert.equal((await a(`boats/${id}`)).status, 404);
});

test("moderation fail-closed, pause persists and cleanup expires private records", async (t) => {
  const { env, DB, a, admin } = await fixture(t);
  await a("session", { method: "POST" });
  const pending = await a(
    "boats",
    post(letter("There is salt on the windows.")),
  );
  const id = pending.payload.id;
  await moderate(admin, "reject", id);
  assert.equal((await a("mine")).payload.boats[0].body, "");
  await moderate(admin, "pause");
  assert.equal((await a("boats")).payload.accepting, false);
  assert.equal((await a("boats", post(letter("Paused letter")))).status, 503);
  await moderate(admin, "resume");
  assert.equal((await a("boats")).payload.accepting, true);
  await DB.prepare("UPDATE boats SET expires = 0 WHERE id = ?").bind(id).run();
  assert.equal((await a("mine")).payload.boats.length, 0);
  await moderate(admin, "cleanup");
  assert.equal(await DB.prepare("SELECT id FROM boats").first(), null);
  env.MODERATOR_TOKEN = "";
  assert.equal(
    (await a("boats", post(letter("Requires a real queue")))).status,
    503,
  );
  assert.equal((await admin("admin")).status, 401);
});

test("an edge network bucket throttles resets and stores only keyed digests", async (t) => {
  const { DB, env } = await fixture(t);
  const address = "192.0.2.18";
  for (let i = 0; i < 36; i++) {
    const fresh = client(env, undefined, address);
    assert.equal((await fresh("session", { method: "POST" })).status, 200);
  }
  const fresh = client(env, undefined, address);
  assert.equal((await fresh("session", { method: "POST" })).status, 429);
  const rate = await DB.prepare(
    "SELECT bucket FROM rate WHERE bucket LIKE 'session:network:%'",
  ).first();
  assert.match(rate.bucket, /^session:network:[a-f0-9]{64}$/);
  assert.ok(!rate.bucket.includes(address));
});

test("SQLite persists pending and approved letters across process bindings", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "paper-boats-test-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, "store", "ocean.sqlite");
  await mkdir(join(folder, "store"));
  const env = {
    DB: await sqliteBinding(path),
    MODERATOR_TOKEN: moderatorToken,
    RATE_SECRET: rateSecret,
  };
  const a = client(env);
  try {
    await a("session", { method: "POST" });
    const result = await a("boats", post(letter("Durable paper")));
    assert.equal(result.status, 201);
    await moderate(client(env, moderatorToken), "approve", result.payload.id);
  } finally {
    env.DB.close();
  }
  env.DB = await sqliteBinding(path);
  try {
    assert.equal((await a("mine")).payload.boats[0].status, "approved");
    assert.equal((await client(env)("boats")).payload.boats.length, 1);
  } finally {
    env.DB.close();
  }
});
