const [action, id] = process.argv.slice(2);
const target = process.env.MODERATION_URL || "http://127.0.0.1:4174";
const token = process.env.MODERATOR_TOKEN;
const actions = [
  "list",
  "approve",
  "reject",
  "remove",
  "dismiss",
  "approve-note",
  "remove-note",
  "pause",
  "resume",
  "cleanup",
];
if (!actions.includes(action) || !token || token.length < 32) {
  console.error(
    "Set MODERATOR_TOKEN and choose an action from " + actions.join(", "),
  );
  process.exit(1);
}
const url = new URL("/api/admin", target);
if (
  url.protocol !== "https:" &&
  !(
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  )
) {
  throw new Error("Use HTTPS for remote moderation.");
}
const response = await fetch(url, {
  redirect: "error",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  },
  ...(action === "list"
    ? {}
    : { method: "POST", body: JSON.stringify({ action, id }) }),
});
const result = await response.json();
console.log(JSON.stringify(result, null, 2));
if (!response.ok) process.exitCode = 1;
