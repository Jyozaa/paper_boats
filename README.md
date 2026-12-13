# Paper Boats

Paper Boats is a fullscreen pixel-art ocean. Write an anonymous letter, fold it into an origami boat, and set it afloat. A moderator can approve it for other visitors to discover. Readers can keep a private reference or return the boat to the current.

![Desktop sample ocean at 1536 × 1024](screenshots/ocean.jpg)

![Writing on white paper](screenshots/writing.jpg)

<table>
  <tr>
    <td><img src="screenshots/portrait.jpg" width="330" alt="Sample ocean in a portrait viewport"></td>
    <td><img src="screenshots/reading.jpg" width="330" alt="An unfolded white sample letter on a phone"></td>
  </tr>
</table>

## Run locally

Use Node.js 22.16 or later on a supported LTS release and npm. Install dependencies with `npm ci`.

```sh
npm run dev
```

Open `http://127.0.0.1:5173`. Vite starts in the labelled sample ocean. The sample letters are fictional, and the sample mode works without a service. Use **About Paper Boats → Visit the shared ocean** or pass `?demo=0` to use the API.

For the local shared service, copy `.env.example` to `.env` and generate different values for `MODERATOR_TOKEN` and `RATE_SECRET` with `openssl rand -hex 32`. Run `npm run api` in a separate terminal. Vite proxies the API to port 4174, and the service stores messages in `.data/ocean.sqlite`. Start with a different `DATABASE_PATH` to isolate experiments. Use the exact loopback URL above, or set `APP_ORIGIN` to the actual frontend origin.

For the built app, run `npm run build && npm start` and open `http://127.0.0.1:4173`. The built app opens the shared ocean. Add `?demo=1` for the sample ocean. Restart the service after changing its configuration.

## Moderation

New releases enter a pending queue. Use `pause` to stop accepting submissions while published letters remain readable. A letter's author can withdraw it from **Kept letters → My releases**. The operator CLI uses the protected moderation API.

```sh
node --env-file=.env server/moderate.js list
node --env-file=.env server/moderate.js approve BOAT_ID
node --env-file=.env server/moderate.js reject BOAT_ID
node --env-file=.env server/moderate.js remove BOAT_ID
node --env-file=.env server/moderate.js dismiss BOAT_ID
node --env-file=.env server/moderate.js pause
node --env-file=.env server/moderate.js resume
```

The queue lists pending letters, reported letters, and pending notes. Read messages in context and apply the community guidelines in the About panel. Use `dismiss` for a resolved report where the letter can stay afloat. The moderator can also run `cleanup` or use `approve-note` and `remove-note` with note IDs. To seed genuine launch letters, ask contributors to submit through the shared ocean and review those letters through the normal queue.

Set `ANNOTATIONS=1` only where a moderator can review travelling notes. A boat can carry three notes of up to 120 characters, with one note per browser credential. Both the note text and the original letter require approval before publication.

## Deploy to Cloudflare Workers and D1

Cloudflare's documented free plan allows 100,000 Worker requests per day, 5 million D1 rows read and 100,000 D1 rows written per day, and 5 GB of total D1 storage across free-plan databases. The app keeps static files on the Workers assets binding and batches ocean discovery and collection checks. Confirm the quotas for your account before opening submissions. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

1. Run `npx wrangler login` and `npx wrangler d1 create paper-boats`. Copy the resulting database ID into `wrangler.jsonc`, replacing the all-zero placeholder.
2. Run `npx wrangler d1 migrations apply paper-boats --remote` and `npm run build`.
3. Deploy with `npx wrangler deploy`. Set two distinct secrets with `npx wrangler secret put MODERATOR_TOKEN` and `npx wrangler secret put RATE_SECRET`. The shared ocean accepts submissions once both secrets are configured and moderation is active.
4. Set `MODERATION_URL` to the HTTPS site URL in the moderator's local environment and run the CLI with the deployed moderator token. Start with limited contributions and confirm the pending, approval, discovery and removal workflow.

For a local Cloudflare runtime, omit the real database ID and run `npx wrangler d1 migrations apply paper-boats --local`, then `npx wrangler dev` after building. Wrangler reads local secrets from an ignored `.dev.vars` file. Use the built-in SQLite service for a local run without Cloudflare tooling.

| Variable                | Purpose                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `MODERATOR_TOKEN`       | At least 32 characters. Protects the moderator queue and actions.                             |
| `RATE_SECRET`           | At least 32 distinct characters. Keys rotating network rate-limit buckets on Workers.         |
| `ANNOTATIONS`           | Default `0`. Set to `1` to accept moderated notes.                                            |
| `PENDING_DAYS`          | Default 30. Rejected letters are redacted immediately and their status expires after 14 days. |
| `PUBLISHED_DAYS`        | Default 180 from approval.                                                                    |
| `REPORT_DAYS`           | Default 30. Withdrawing or removing a boat deletes its reports and notes.                     |
| `APP_ORIGIN`            | Optional canonical origin for write requests. Use the full origin without a trailing slash.   |
| `DATABASE_PATH`, `PORT` | Local SQLite file and HTTP port.                                                              |
| `MODERATION_URL`        | HTTPS live origin or the local moderation server URL.                                         |

## How it works

- **Water.** The WebGL shader uses overlapping fields of coastal blue, broken crests and occasional glints. A Canvas 2D renderer uses the same world projection during WebGL startup failure or context loss. Wheel, pinch and the zoom controls change the ocean view from 70% to 150%. The percentage button restores the default view. [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) · [Fractal Brownian motion](https://thebookofshaders.com/13/)
- **Boats.** Damped drift and pairwise separation run in world coordinates. Each white hull rolls around its keel. The same pose locates its thin contact shadow, trailing pixel strokes, and pickup or landing. The accessible target stays usable even at the smallest zoom. Existing material values are normalized in the renderer and new releases use the compatible plain value.
- **Origami.** The paper follows a fixed crease map. The half, corners, brim and lower points rotate around hinges. Linked triangular surfaces form both diamond collapses, and the final opening uses a connected hull pose. A depth buffer controls overlap and shades creases on the paper. The reversible animation and the native reader share one measured sheet and its pixel outline. Reduced motion bypasses the folds and sway. [Traditional paper boat instructions](https://origami.guide/origami-vehicles/origami-boats/traditional-origami-boat/)
- **Sound.** The ocean bed uses a crossfaded lapping-water recording. A pair of gently filtered and panned gull calls takes turns at irregular intervals of roughly 35–114 seconds. Paper rustle and water-contact sounds are synthesised. Playback starts after a gesture and stays silent by default. Sound preferences persist, and hidden tabs suspend the mix. [Web Audio autoplay guidance](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)
- **Circulation.** Visitors share approved letters through the database and each device simulates its own ocean. An indexed random starting point samples available releases in batches. Recently discovered IDs are excluded temporarily and author-owned letters stay out of that browser's discovery pool. The reader can return a boat without modifying its publication state.

## Privacy and limits

The API exposes plain text, material, and approximate age for approved letters. It binds SQL parameters, limits streamed request size, checks same-origin writes, and requires a protected moderator token for queue changes. Submission IDs make retries safe, and duplicate content from one browser is limited. When running on the edge, the service keys short-lived network buckets using a rotating HMAC, without storing raw network addresses. The hosting provider may process addresses and request information. Infrastructure logs and provider backups are subject to the host's retention settings. [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)

An HTTP-only ownership cookie authorizes withdrawal, and the database stores its hash. Shared saved copies keep message IDs on the current browser and check availability when opened. Clearing browser data removes the draft, collection, and ownership credential. The moderator can remove a letter for a visitor who loses that credential. The service cannot recall copies made outside Paper Boats.

The server screens size, control characters, common contact patterns, and links. Human review is the publication gate for harassment, exploitation, threats, impersonation, and personal information. Keep a moderator available before opening submissions. The fold uses rigid hinge rotations and linked panels, with an art-directed final opening. Its stepped cast shadows approximate real paper lighting. Performance depends on device, browser, and viewport.

## Verification

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:browser
npx wrangler deploy --dry-run
```

Browser tests use Google Chrome and isolated contexts with a disposable SQLite service. They cover touch and keyboard discovery, anchored zoom, paper handoff, legacy white paper, WebGL fallback and the two-visitor moderation flow. The service tests exercise review gates, ownership, reports, annotation visibility, origin checks, invalid input, idempotency, throttling and retention. See [visual QA notes](docs/visual-qa.md) and [asset credits](ASSETS.md).
