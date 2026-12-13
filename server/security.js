const encoder = new TextEncoder();
const hour = 3600000;
const bytesToHex = (bytes) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export const securityHeaders = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(value, status = 200, headers = {}) {
  return Response.json(value, {
    status,
    headers: { ...securityHeaders, "Cache-Control": "no-store", ...headers },
  });
}

export async function body(request) {
  if (
    !request.headers.get("Content-Type")?.match(/^application\/json(?:;|$)/i)
  ) {
    throw new HttpError(415, "Use a JSON request.");
  }
  const limit = 4096;
  if (Number(request.headers.get("Content-Length")) > limit) {
    throw new HttpError(413, "This request is too large.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "This request is empty.");
  let size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let content = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new HttpError(413, "This request is too large.");
      }
      content += decoder.decode(value, { stream: true });
    }
    content += decoder.decode();
    const result = JSON.parse(content);
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error();
    return result;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "This request could not be read.");
  }
}

export async function digest(value) {
  return bytesToHex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(value)),
    ),
  );
}

export function hasModerator(env) {
  return (
    typeof env.MODERATOR_TOKEN === "string" &&
    /^[!-~]{32,256}$/.test(env.MODERATOR_TOKEN)
  );
}

export async function authorize(request, env) {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([!-~]{32,256})$/)?.[1];
  if (!token || !hasModerator(env)) return false;
  const a = await digest(token);
  const b = await digest(env.MODERATOR_TOKEN);
  let difference = 0;
  for (let i = 0; i < a.length; i++)
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export async function visitor(request, env, url) {
  const secure = url.protocol === "https:" && env.LOCAL !== "1";
  const name = secure ? "__Host-paper-owner" : "paper-owner";
  const token = request.headers
    .get("Cookie")
    ?.match(new RegExp("(?:^|;\\s*)" + name + "=([0-9a-f]{64})(?:;|$)"))?.[1];
  const fresh = token || bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  return {
    owner: await digest(fresh),
    headers: token
      ? {}
      : {
          "Set-Cookie": `${name}=${fresh}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? "; Secure" : ""}`,
        },
    existing: Boolean(token),
  };
}

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function letterText(value, limit) {
  if (typeof value !== "string")
    throw new HttpError(422, "Write something on the paper first.");
  const text = value.replace(/\r\n?/g, "\n").normalize("NFC").trim();
  if (
    !text ||
    text.length > limit ||
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(
      text,
    )
  ) {
    throw new HttpError(
      422,
      `Use between 1 and ${limit} characters of plain text.`,
    );
  }
  const screening = text
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\u2060\ufeff]/gu, "");
  if (
    /(?:https?:\/\/|www\.|\b[\w.+-]+\s*@\s*[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[ ().-]*){9,}|\b(?:discord\.gg|t\.me|bit\.ly)\/)/iu.test(
      screening,
    )
  ) {
    throw new HttpError(
      422,
      "Please leave links and private contact details out of your letter.",
    );
  }
  return text;
}

export async function rateLimit(env, request, action, owner, max, ipMax, now) {
  const window = Math.floor(now / hour) * hour;
  const address = request.headers.get("CF-Connecting-IP");
  const buckets = [[`${action}:owner:${owner}`, max]];
  if (address && env.RATE_SECRET?.length >= 32) {
    const day = Math.floor(now / (24 * hour));
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(env.RATE_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(`${day}:${address}`),
    );
    buckets.push([
      `${action}:network:${bytesToHex(new Uint8Array(mac))}`,
      ipMax,
    ]);
  }
  const updates = buckets.map(([bucket, limit]) =>
    env.DB.prepare(
      "INSERT INTO rate VALUES (?, ?, 1) ON CONFLICT(bucket, window) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count",
    ).bind(bucket, window, limit),
  );
  const results = await env.DB.batch(updates);
  if (results.some((result) => result.results.length === 0)) {
    throw new HttpError(
      429,
      "Give the water a little time before trying again.",
    );
  }
}
