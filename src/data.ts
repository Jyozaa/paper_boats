import type {
  BoatMeta,
  Letter,
  OwnedLetter,
  Submission,
  SubmissionStatus,
  ValidatedCopies,
} from "./contracts";

const day = 86400000;
const sampleTexts: [number, string][] = [
  [
    5,
    "Our library used to put a wooden box of pencils by the door. I always took the shortest one. It felt nice to give a pencil a little more time.",
  ],
  [
    62,
    "My grandfather kept spare buttons in a tin that smelled like oranges. When I found it again, none of the buttons matched anything I owned. I kept the tin.",
  ],
  [
    12,
    "The basil on my windowsill has finally put out another leaf. I turned the pot a little towards the morning light.",
  ],
  [
    1,
    "Someone on the bus opened an umbrella indoors and we all laughed. I thought about it all the way home.",
  ],
  [
    25,
    "There’s a moment just before the kettle boils when the whole kitchen seems to go quiet. I like being awake for it.",
  ],
  [
    10,
    "I taught my niece to skip a stone. We counted the ones that sank straight away, too.",
  ],
  [
    3,
    "On Tuesdays the bakery makes too many rolls. The baker puts two in my bag and charges me for one.",
  ],
  [
    48,
    "The first time I saw snow I thought the whole street had forgotten how to make a sound.",
  ],
];
const samples: Letter[] = sampleTexts.map(([age, body], index) => ({
  id: `sample-${index + 1}`,
  paper: "ivory",
  body,
  created: Date.now() - age * day,
  sample: true,
}));

export const sampleBoats = samples;
export const isSample = (id: string) => id.startsWith("sample-");

export function storage(mode: string) {
  const prefix = `paper-boats:${mode}:`;
  return {
    get<T>(key: string, fallback: T): T {
      try {
        return (
          JSON.parse(localStorage.getItem(prefix + key) ?? "null") ?? fallback
        );
      } catch {
        return fallback;
      }
    },
    set(key: string, value: unknown) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {
        /* private mode may disable storage */
      }
    },
  };
}

export class NetworkError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let session: Promise<{ ok: true }> | undefined;
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response;
  const timeout = AbortSignal.timeout(8000);
  try {
    response = await fetch(`/api/${path}`, {
      cache: "no-store",
      ...options,
      signal: options.signal
        ? AbortSignal.any([timeout, options.signal])
        : timeout,
      headers: options.body
        ? { "Content-Type": "application/json" }
        : undefined,
    });
  } catch {
    throw new NetworkError("The ocean is out of reach. Please try again.", 0);
  }
  const content = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new NetworkError(
      content.error || "The ocean is out of reach. Please try again.",
      response.status,
    );
  return content;
}

async function change<T>(
  path: string,
  method: "POST" | "DELETE",
  value?: unknown,
): Promise<T> {
  session ??= request<{ ok: true }>("session", { method: "POST" }).catch(
    (error) => {
      session = undefined;
      throw error;
    },
  );
  await session;
  try {
    return await request<T>(path, {
      method,
      body: value === undefined ? undefined : JSON.stringify(value),
    });
  } catch (error) {
    if (error instanceof NetworkError && error.status === 403)
      session = undefined;
    throw error;
  }
}

export const remote = {
  boats: (seen: Set<string>) =>
    request<{ boats: BoatMeta[]; accepting: boolean; annotations: boolean }>(
      `boats?seen=${[...seen].slice(-36).join(",")}`,
    ),
  read: (id: string, signal?: AbortSignal) =>
    request<Letter>(`boats/${id}`, { signal }),
  kept: (ids: string[]) =>
    request<ValidatedCopies>(`kept?ids=${ids.join(",")}`),
  mine: () => request<{ boats: OwnedLetter[] }>("mine"),
  release: (letter: Submission) =>
    change<{ id: string; status: SubmissionStatus }>("boats", "POST", letter),
  report: (id: string, reason: string) =>
    change<{ ok: true }>(`boats/${id}/report`, "POST", { reason }),
  note: (id: string, text: string) =>
    change<{ status: "pending" }>(`boats/${id}/note`, "POST", { body: text }),
  withdraw: (id: string) => change<{ ok: true }>(`boats/${id}`, "DELETE"),
};

export async function readLetter(
  id: string,
  demo: boolean,
  signal?: AbortSignal,
): Promise<Letter> {
  if (demo) {
    const letter = samples.find((sample) => sample.id === id);
    if (letter) return letter;
    throw new NetworkError("This sample boat is no longer available.", 404);
  }
  return remote.read(id, signal);
}
