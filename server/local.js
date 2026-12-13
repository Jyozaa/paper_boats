import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFile, mkdir, stat } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";
import { securityHeaders } from "./security.js";

const migration = new URL("../migrations/0001_ocean.sql", import.meta.url);
export async function sqliteBinding(path = ":memory:") {
  if (path !== ":memory:") await mkdir(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
  );
  db.exec(await readFile(migration, "utf8"));
  const prepare = (sql, values = []) => ({
    bind: (...args) => prepare(sql, args),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
    run: async () => ({
      meta: { changes: Number(db.prepare(sql).run(...values).changes) },
    }),
    rows: () => ({ results: db.prepare(sql).all(...values) }),
  });
  return {
    close: () => db.close(),
    prepare,
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => statement.rows());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function staticAssets(root) {
  return {
    async fetch(request) {
      if (!["GET", "HEAD"].includes(request.method))
        return new Response(null, { status: 405 });
      const url = new URL(request.url);
      const relative =
        url.pathname === "/"
          ? "index.html"
          : decodeURIComponent(url.pathname).slice(1);
      const path = resolve(root, relative);
      if (!path.startsWith(root + sep))
        return new Response(null, { status: 404 });
      try {
        const details = await stat(path);
        if (!details.isFile()) return new Response(null, { status: 404 });
        return new Response(
          request.method === "HEAD" ? null : await readFile(path),
          {
            headers: {
              ...securityHeaders,
              "Content-Type":
                types[extname(path)] || "application/octet-stream",
              "Content-Length": String(details.size),
              "Cache-Control": relative.startsWith("assets/")
                ? "public, max-age=31536000, immutable"
                : "no-cache",
            },
          },
        );
      } catch {
        return new Response(null, { status: 404 });
      }
    },
  };
}

export async function startServer({
  port = 4174,
  database,
  origin,
  production = false,
  vars = {},
} = {}) {
  const DB = await sqliteBinding(database);
  const env = {
    LOCAL: "1",
    APP_ORIGIN: origin,
    ...vars,
    DB,
    ASSETS: production ? staticAssets(resolve("dist")) : undefined,
  };
  await worker.scheduled(null, env, {
    waitUntil: (job) => job.catch((error) => console.error(error.name)),
  });
  const timer = setInterval(
    () =>
      worker.scheduled(null, env, {
        waitUntil: (job) => job.catch((error) => console.error(error.name)),
      }),
    3600000,
  );
  timer.unref();
  const server = createServer(async (incoming, outgoing) => {
    try {
      const host =
        env.APP_ORIGIN || `http://127.0.0.1:${server.address().port}`;
      const method = incoming.method;
      const request = new Request(new URL(incoming.url, host), {
        method,
        headers: Object.entries(incoming.headers).filter(
          ([key]) => key !== "cf-connecting-ip",
        ),
        ...(method === "GET" || method === "HEAD"
          ? {}
          : { body: Readable.toWeb(incoming), duplex: "half" }),
      });
      const response = await worker.fetch(request, env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(400, securityHeaders);
      outgoing.end();
    }
  });
  server.requestTimeout = 15000;
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", done);
  });
  server.once("close", () => {
    clearInterval(timer);
    DB.close();
  });
  return server;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)
) {
  const production = process.argv.includes("--production");
  const port = Number(process.env.PORT || (production ? 4173 : 4174));
  const origin =
    process.env.APP_ORIGIN || `http://127.0.0.1:${production ? port : 5173}`;
  const server = await startServer({
    port,
    database: process.env.DATABASE_PATH || ".data/ocean.sqlite",
    origin,
    production,
    vars: process.env,
  });
  console.log(
    `Paper Boats listening at http://127.0.0.1:${server.address().port}`,
  );
}
