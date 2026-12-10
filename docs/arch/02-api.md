# 02 — The HTTP surface: contract, status discipline and what an unjoined caller may reach

> [!NOTE]
> Paths starting `src/`, `routes/`, `lib/` or `tests/` are relative to `core/` (`routes/` and `lib/` under
> `core/src/`). Worker paths are given in full. Line numbers (`:NN`) may have drifted; the named symbol is
> the authority. Counts and call sites were last checked against main on 2026-12-10.

**IDs:** `XR-API-nn`
---

## What this section covers

`src/routes/api` holds 134 `+server.ts` handlers (62 of them under `admin/`) and one helper module
(`audit/[mediaId]/audit-shape.ts`), counted with `find src/routes/api -name '+server.ts'`. Together with
`src/hooks.server.ts`, which every request passes before its route, they are the app's only non-websocket seam. The
websocket is where the party happens and where most design attention has gone. HTTP is where a guest joins
(`/api/join`), searches (`/api/songs/search`), asks for compute (`/api/process`), where the admin changes box policy
(`/api/admin/network`, `/rules`, `/profile`) and deletes a song from the library (`DELETE /api/admin/library/{mediaId}`,
with an Undo window through `…/restore`), and where anything on the LAN that is not a browser arrives.

The rows below govern the **contract**, not the behaviour behind it: the shape of a refusal, which status code a
fault gets, whether a request may be safely retried, what a body may contain, and what an unauthenticated caller may
do and learn. They do not restate what each endpoint computes (that is [SERVER.md](../SERVER.md) and
`../ARCHITECTURE.md`), and they do not reopen the authority policy. That policy lives in three places:
`lib/server/capabilities.ts` (`can()`, what the machine lets an actor do), `lib/server/rooms/room-gate.ts` (`roomGate`,
the room host's locks) and `lib/server/host-gate.ts` (`requireAdmin`, plus the hook's `needsAdmin` prefix rule). Where a
row touches authority, it is about **how a refusal is expressed over HTTP**.

**Consumers, verified by call site** (a grep for `/api/` string literals in `routes/` and `lib/` outside `routes/api`
and `lib/server`, then read).

- **Phone.** Page loads in `routes/(client)` (`+page.server.ts`, `browse/[shelf]`, `crates`, `crates/[crateId]`,
  `duet/[mediaId]`, the `room/**` pages, `you/nights/[id]/+page.ts`) and `routes/(moment)` (`ended`, `join/[code]`,
  `removed`), and the modules under `lib/client/**`. Between them they read and write `/api/join*`, `/api/account/*`,
  `/api/me/**`, `/api/room/**`, `/api/songs/**` and `/api/process` (`lib/client/song/remake.ts`), plus the turn's
  lyrics (`lib/client/turn/singing.ts`). Most calls go through the one typed client, `lib/party/api.ts` (`request`,
  `api`), which resolves every answer to `ApiOk`, `ApiError` or a client-side `network` error, and picks the code from
  the status alone when a failure body is not an `ApiError` (`fromStatus`). A few call sites use raw `fetch`, for
  example `routes/(moment)/removed/+page.svelte`, which polls `GET /api/me` and reads only the status.
- **Admin.** The `routes/admin/**` pages and `lib/admin` (`AdminHome.svelte`, `library.ts`, `lyrics.ts`,
  `parts/TestSheet.svelte`, `sign-in.ts`) read `/api/admin/**`, `/api/audit/{mediaId}` (`lib/admin/library.ts`) and
  `/api/songs/search` (the banned-songs page). `lib/admin/api.ts` (`adminRequest`) wraps the typed client and sends
  `not_joined` or `admin_only` to sign-in.
- **The TV reads one endpoint**, `GET /api/tv/turns/{turnId}/lyrics`, at the URL the server hands it as
  `now.lyricsUrl` (`lib/tv/stage/lyrics-fetch.ts`, for `T04Stage.svelte`; `T03Intro.svelte` reads ahead). It branches
  on the status alone: 404 means no lyrics. Its first paint is `routes/tv/+page.server.ts`'s `TvSnapshot`, and
  everything else comes over the websocket.
- **No app call site.** `/api/library`, `/api/search`, `GET /api/settings` and `/api/people` are fetched only by
  Playwright specs under `tests/playwright/` and by `scripts/hot-paths/bench.ts`; `/api/search`'s own header says
  "No screen calls it now". `/api/me/export` has no caller outside its route.

---

## What reading the code contradicted

Recorded because each was expected to go the other way.

| Expected | The code actually says | Consequence |
| --- | --- | --- |
| The API has one error envelope, so every failure reads alike | The envelope exists: `ApiError` (`lib/contract/errors.ts`), answered through `apiFail` (`lib/server/http/api.ts`) and the helpers built on it (`withCaller`, `apiError`, `adminError`, `roomGateRefusal`, `adminRefused`, `songs/http.ts`'s `fail`). Five handlers still answer outside it: `process/+server.ts` (`json({ error })`, and `processRefusal`'s `{ error, reason }`), `me/+server.ts` GET (`{ singer: null }`), `me/export/+server.ts` and `people/+server.ts` (`{ error: 'join first' }`) and `audit/[mediaId]/+server.ts` (SvelteKit's `error()`). So do the hook's own refusals (`hooks.server.ts`, 403 cross-site and 415, `{ error }`) and `requireJsonType` (`lib/server/http/json-body.ts`, `error(415, …)`) | `XR-API-01` |
| The envelope's `reason` reaches the phone that asked | `lib/party/api.ts` takes a body as an answer only when it has a boolean `ok`. `process`'s refusals have none, so the phone sees the status alone: 409 is `internal` and 429 is `rate_limited`, and `reason: 'not-processable'` reaches no client over HTTP. `lib/client/song/remake.ts` works only because 429 maps to `rate_limited` | `XR-API-04`. A reason sent off the envelope is a reason not sent |
| An open GET that compares itself to search is as safe as search | `library/+server.ts`'s header still calls itself "Read-only and unauthenticated, like /api/search". `search/+server.ts` now refuses a caller with no session (`401 not_joined`, #3811), and the hits it finds online are upserted into the catalog (`lib/server/media/online-search.ts`) | `XR-API-09`. The search header is honest ("writes their hits to the catalog"); the library header that describes it is not |

### Negative findings — what was searched for and not found

- **No schema validator is a dependency.** `core/package.json` lists none of `zod`, `valibot`, `ajv`, `yup`,
  `superstruct`, `@sinclair/typebox` or `arktype`. Body checks are the field helpers in `lib/server/http/json-body.ts`
  (`readJsonBody`, `readJsonPatch`, `readOptionalJson`, `requiredString`) and a set of hand-written whole-body parsers
  (`XR-API-05`). So `XR-API-05` is a requirement to finish a pattern, not to adopt a library.
- **No limit covers the open reads.** Writes and the costly reads are capped per family: the shared write bucket per
  singer and per kept person (`takeWrite`, `lib/server/http/with-caller.ts`); the host's own write cap (`takeHostWrite`,
  `lib/server/rooms/host-service.ts`); search, 20 in 10 s per singer (`lib/server/songs/http.ts`); join
  (`joinRateLimit`, `lib/server/singers/join-request.ts`) and the join preview, 30 a minute per address; login and
  reset, per address (`lib/server/people/accounts.ts`); room settings, its own bucket (`room/settings/+server.ts`).
  Nothing caps `GET /api/library`, `GET /api/settings`, `GET /api/tv/turns/{turnId}/lyrics` or `GET /api/room/ended`,
  and `hooks.server.ts` has no per-address limiter (`XR-API-10`).
- **The request body size is capped in one place.** `server.ts` sets Bun's `maxRequestBodySize` to `MAX_BODY_BYTES`,
  1 MiB (`lib/server/http/limits.ts`). `git ls-files` matches no `svelte.config.*`, so no other layer declares a limit.
- **No test asserts the envelope or the auth posture across every endpoint.** `tests/unit/routes/admin/route-walk.test.ts`
  reads the route files and drives every method of every `/api/admin/**` handler signed out and as a joined guest.
  Nothing walks the other 72 route files; the tests under `tests/unit/routes/api/` assert a status on the arms they
  exercise. That is `XR-API-12`, and it is why several `Check`s below name a file that does not exist.

---

## Group A — The envelope

### XR-API-01 — Every endpoint answers one error envelope

| Field | Content |
| --- | --- |
| **Statement** | Every failure response from `routes/api/**`, and from the request guard in `hooks.server.ts`, carries the `ApiError` envelope of `lib/contract/errors.ts`: `{ ok: false, code, retryable, detail? }`, where `code` is an `ErrorCode` and any reason sits in `detail`. No handler answers a failure with another body shape, another key or a non-JSON body. Named exemption: the answers `server.ts` makes before any route runs (400 for an unreadable Host, 421 for a Host core does not answer to, both `text/plain` from `lib/server/http/allowed-host.ts`). |
| **Surfaces** | Phone (`lib/party/api.ts` reads `code` and maps it to copy in `lib/copy/errors.ts`). Admin (`lib/admin/api.ts`, plus `detail.message` read by `lib/admin/lyrics.ts`). TV (`lib/tv/stage/lyrics-fetch.ts`, status only). |
| **Rationale** | The clients branch on `code` and fall back to the status when the body is not an `ApiError`. A handler off the envelope loses its code and its reason without any error being raised, and the phone shows a sentence chosen for some other fault. |
| **Source** | Cited, and the outliers are exhaustive for `routes/api` and the hook: found by grepping for `json({ error`, `{ status: 4…/5… }`, `error(` and `new Response(`, then reading the imports and failure lines of every handler that names neither `apiFail` nor `withCaller`. On the envelope: `apiFail` itself and the helpers on it (`withCaller`, `host-gate.ts`'s `apiError`, `adminError` and `adminRefused`, `songs/http.ts`'s `fail` and `missingSong`, `rooms/host-http.ts`'s `hostWrite`, `room-gate.ts`'s `roomGateRefusal`, `banned-http.ts`). Four sites build the same shape by hand: `join/+server.ts`, `join/[code]/+server.ts`, `room/featured-crate/+server.ts` and the `room/crates` POST ceiling. Off it: `process/+server.ts` (`json({ error })`, and `processRefusal`'s `{ error, reason }` from `lib/server/jobs/start-process.ts`); `me/+server.ts` GET (`{ singer: null }`); `me/export/+server.ts` and `people/+server.ts` (`{ error: 'join first' }`); `audit/[mediaId]/+server.ts` (SvelteKit `error()`); `hooks.server.ts` (`{ error }` for 403 cross-site and 415); `requireJsonType` in `lib/server/http/json-body.ts` (`error(415, …)`, reached by every handler that reads a body through that module). `adminError` is on the envelope but carries the old text in `detail.message`, marked in `host-gate.ts` as a shortcut. |
| **Acceptance** | **Given** each exported handler under `routes/api/**`, and the hook's guard, **when** each is driven into every failure branch it can reach, **then** every response with a status of 400 or more parses as JSON, has `ok: false`, a `code` in `ErrorCode` and a boolean `retryable`. **And** a single branch answering `{ error: … }`, `{ message: … }`, `{ singer: null }` or a non-JSON body falsifies it. |
| **Check** | A walk over every route file and method, asserting the envelope on each failure arm. **It does not exist.** `tests/unit/routes/admin/route-walk.test.ts` already does this for `/api/admin/**` on the no-session and guest arms, and its route-file walk is the harness to extend. `tests/unit/server/http/with-caller.test.ts` covers the shared shell and `tests/unit/lib/party/api.test.ts` the client's status fallback. |
| **Priority** | **Should ship. Partly met.** The envelope is the norm and the client is built on it. No live consumer breaks today: `/api/people` and `/api/me/export` have no app caller, `/api/me` is read by status only, and `process` and `audit` work through the client's status fallback. That makes the outliers cheap to fix now. |

> **Recommendation (not decided).** Put the outliers on `apiFail` rather than adding a normalising layer: `process`
> as `XR-API-04` says; `me/export`, `people` and `me` GET as `apiFail(401, 'not_joined')` (`restoreCheck` in
> `lib/client/moment/restored.ts` reads only a 200's body); `audit`'s `error()` throws as `apiFail(400 | 401 | 404, …)`;
> the hook's 403 and 415 as `apiFail` (`ErrorCode` has no 415 code, so `bad_request` or a new one); and
> `requireJsonType` returning a response rather than throwing. Drop `adminError`'s `detail.message` once
> `lib/admin/lyrics.ts` stops reading it.

---

### XR-API-02 — "You have no session" is one answer, not several

| Field | Content |
| --- | --- |
| **Statement** | Every endpoint that requires a session answers a missing or unrecognised one with the **same** status and the **same** body, `401` with `{ ok: false, code: 'not_joined', retryable: false }`. The sentence the guest reads for `not_joined` says what to do. |
| **Surfaces** | Phone (every write path, `/api/me/**`, `/api/room/**`, `/api/songs/**`, `/api/process`). Admin (`/api/admin/**` and `/api/audit/{mediaId}`). TV exempt: the one route it reads asks no session. |
| **Rationale** | A guest whose cookie was discarded hits several endpoints in one session. The server now answers with one code, so the remaining risk is the sentence: today `not_joined` reads "Couldn't save", which names no remedy for a fault whose only remedy is to join again. |
| **Source** | Cited, from a grep for `401` across `routes/api`, `lib/server` and `hooks.server.ts`. `not_joined` is the answer of `withCaller` (`lib/server/http/with-caller.ts`), `roomGateRefusal`, `adminRefused` and every direct `apiFail(401, 'not_joined')` or `apiError(401, 'not_joined')`. Five handlers differ, the same five as `XR-API-01`: `me/+server.ts` GET (`{ singer: null }`), `me/export` and `people` (`{ error: 'join first' }`), `process` (`{ error: 'not joined' }`) and `audit/[mediaId]` (`error(401, 'not joined')`). One endpoint answers a missing session with a different **status**: `me/keep/+server.ts` answers `403 forbidden`, which `tests/unit/routes/api/me/keep-me.test.ts` pins as D-34's choice. The server sends no sentence: `lib/copy/errors.ts` ("Components never show the server's own text") maps `not_joined` to `en.state.couldntSaveShort`, "Couldn't save", in the group the file marks as a shortcut. |
| **Acceptance** | **Given** a request with no session cookie, **when** it is sent to each session-requiring endpoint in turn, **then** every response is 401 and every body is byte-identical to `{ ok: false, code: 'not_joined', retryable: false }`; any other status or body falsifies it, unless this row names that endpoint as an exemption. **And** `errorCopy({ code: 'not_joined' })` names joining again. |
| **Check** | The `XR-API-01` walk, asserting the no-cookie arm of each handler. **It does not exist** outside admin, which `tests/unit/routes/admin/route-walk.test.ts` covers. `tests/unit/server/http/with-caller.test.ts` pins the shared shell's 401; `tests/unit/routes/api/host/host-gate.test.ts` and `tests/unit/server/rooms/room-gate-every-control.test.ts` pin it for the host and room-control writes. The copy clause has no test. |
| **Priority** | **Should ship. Partly met.** The code is one answer everywhere but five handlers and `/api/me/keep`, and the sentence has no remedy. |

> **Recommendation (not decided).** Fix the five handlers as `XR-API-01` says. Either give `/api/me/keep` a 401 for
> no session, keeping 403 for a phone that cannot prove the person, or name it here as an exemption. Then give
> `not_joined` its own sentence in `lib/copy/errors.ts`, one that names joining again.

---

### XR-API-03 — A capability refusal is 403, not a 401 telling a joined guest to join

| Field | Content |
| --- | --- |
| **Statement** | An endpoint distinguishes **unauthenticated** (no session: 401 `not_joined`) from **unauthorised** (a real session the policy excludes: 403), and the 403's `code` names what was missing rather than telling the caller to join. |
| **Surfaces** | Phone (room controls: `/api/room/**` writes under the room host's locks). Admin (`/api/admin/**`, and `/api/audit/{mediaId}`'s history). TV exempt. |
| **Rationale** | A joined guest who is refused for lack of standing, then told to join, is told to do what they have already done, on the surface with the least room to explain. |
| **Source** | Cited. `can()` is real: `lib/server/capabilities.ts` gives the host every capability and refuses the ones in `HOST_ONLY` to anyone else, joined or not. Its HTTP call site is `audit/[mediaId]/+server.ts`, which gives a joined guest the catalog row and the host the history, and answers 401 to anyone else. Admin routes are gated by `requireAdmin` and `adminRefused` (`lib/server/host-gate.ts`) behind the hook's `needsAdmin` rule: 401 `not_joined` with no session, 403 `admin_only` for a joined guest. Room controls are gated by `roomGate` and `roomGateRefusal` (`lib/server/rooms/room-gate.ts`): 401 `not_joined`, or 403 `locked` with `detail.host` naming the room's host. Other standing checks answer 403 `forbidden` or `not_yours` after the session check: key-only admin acts (`detail.need: 'key'`), host hand-over, kept-person routes. `lib/copy/errors.ts` turns `locked` into a sentence naming the host; on admin pages `adminRequest` sends `admin_only` to sign-in. |
| **Acceptance** | **Given** a request with no session cookie to a gated endpoint, **then** the response is 401 `not_joined`. **Given** a valid session the policy excludes, **then** the response is 403, and its `code` is `admin_only`, `locked`, `forbidden` or `not_yours`, never `not_joined`. |
| **Check** | `tests/unit/routes/admin/route-walk.test.ts` (both arms, every `/api/admin/**` method, at the hook and in the handler). `tests/unit/routes/api/host/host-gate.test.ts` (a joined guest gets 403, a cookieless caller or the TV 401, on the host-only writes). `tests/unit/server/rooms/room-gate-every-control.test.ts` (`locked` versus `not_joined` for every control). `tests/unit/server/capabilities.test.ts` (`can()`'s truth table). `tests/unit/routes/api/audit/[mediaId]/handler.test.ts` (guest row, unjoined 401). |
| **Priority** | **Met** (proposal 30, PR 1), except `/api/me/keep`'s no-session 403, which `XR-API-02` governs. |

---

### XR-API-04 — The same fault gets the same status code across endpoints

| Field | Content |
| --- | --- |
| **Statement** | A given fault class answers one status and one `code` everywhere it can occur. In particular, "the `mediaId` you named is not a song this box knows" is `404 not_found` on every endpoint that takes a `mediaId`. While boot is still restoring songs, the deliberate `503 starting` with Retry-After stands as its own fault. |
| **Surfaces** | Phone: process (`lib/client/song/remake.ts`), song detail (`lib/client/song/detail.ts`, `routes/(client)/duet/[mediaId]/+page.server.ts`), lyrics report (`lib/client/song/ReportSheet.svelte`). Admin: `routes/admin/library/[mediaId]`, `routes/admin/metrics/[mediaId]`, `lib/admin/library.ts`, `lib/admin/lyrics.ts`. TV exempt: it names a turn, not a song. |
| **Rationale** | The client picks the code from the status when the body is not an `ApiError` (`lib/party/api.ts`), and branches on the code. The same fault arriving as two statuses makes a correct client impossible to write from the contract alone. |
| **Source** | Cited, from reading every route that takes a `mediaId` in its path or body. Unknown media is `404 not_found` at `songs/[mediaId]` and `songs/[mediaId]/lyrics-report` (`missingSong`; `503 starting` while boot restores, #3451), at `admin/library/[mediaId]` (GET, PATCH, DELETE), `…/keep`, `…/lyrics` (through the `REFUSED` fault-to-status table in `lib/server/media/admin-lyrics.ts`, `'unknown-media': 404`), `…/lyrics/undo`, `…/remake`, `admin/metrics/songs/[mediaId]`, `admin/library/merge`, `admin/library/different` and `admin/banned-songs` POST, and at `audit/[mediaId]` (404, off the envelope). One route disagrees: `process` answers unknown media **409** (`processRefusal`, `lib/server/jobs/start-process.ts`), and uses 409 too for a metadata-only source (`reason: 'not-processable'`), the song playing, and a failure to start, none of them an `ApiError`, so the phone receives every one as `internal`. The pattern to copy is in the same tree: `admin/library/[mediaId]` answers `409 stale` with `detail.reason`. |
| **Acceptance** | **Given** a `mediaId` no catalog row matches, **when** it is sent to every `mediaId`-taking endpoint after boot's restore, **then** all answer `404 not_found`; any one answering another status falsifies it. **Given** `process`'s 409 arms, **then** each is an `ApiError` with a distinct `detail.reason`. |
| **Check** | A route test driving the unknown-media arm of every such handler and asserting one status and code. **It does not exist.** Single-route arms exist: `tests/unit/routes/api/admin/library.test.ts` (unknown is 404 `not_found`), `tests/unit/routes/api/lyrics-reports.test.ts` (404, and 503 while restoring), and `tests/unit/routes/api/process/not-processable-arm.test.ts`, which pins `process`'s unknown-media **409** and would change with the fix. |
| **Priority** | **Should ship. Partly met.** One route of thirteen disagrees, and it is the one a guest's phone calls. |

> **Recommendation (not decided).** Put `process` on `apiFail`, like the rest. Unknown media becomes `404 not_found`;
> the remaining 409 arms each get a code and a `detail.reason`, following `admin/library/[mediaId]`'s `409 stale`; the
> over-limit 429 becomes `rate_limited` with `detail.reason: 'over-limit'`. Update `not-processable-arm.test.ts` in the
> same change.

---

## Group B — What a request may say

### XR-API-05 — A body is validated as a whole against a declared shape

| Field | Content |
| --- | --- |
| **Statement** | Every endpoint that reads a request body validates that body against a **declared** shape before using any of it, and states whether an unrecognised field is rejected or ignored. Per-field inline `typeof` checks at the point of use do not satisfy this. |
| **Surfaces** | Phone (join, `PATCH /api/me`, `me/password`, playlists, `room/*` host and settings writes, lyrics reports); operator pages (`api/admin/*`, including the library, lyrics, rules and network writes). TV exempt. |
| **Rationale** | Validation spread across the point of each field's use has no place to notice what the body contained that no branch read. That is how a request can be accepted, answered 200, and have its payload silently dropped: the defect class `XR-API-06` governs, which this rule catches structurally. |
| **Source** | Cited for the current posture, `UNSOURCED` for the choice of mechanism. 58 route files read a body, through five readers (by grep of `routes/api` for each by name): `readJsonBody` (42 files), `readJsonPatch` (9), `readBody` (4, `lib/server/nights/http.ts`), `readOptionalJson` (2) and an inline `request.json` (join). The first four in `lib/server/http/json-body.ts` refuse a body that is not `application/json` with 415 (`requireJsonType`). Malformed JSON is handled differently by each: `readJsonBody` degrades an unparseable or non-object body to `{}` on purpose, "so a malformed request takes the caller's own required-field 400"; `readJsonPatch` and `readOptionalJson` return null and the route answers 400; `readBody` returns `BAD` and the route answers 400; join passes `request.json().catch(() => null)` to `parseJoinRequest`. Every one of these refusals is a generic `400 bad_request`; none says the body did not parse. And because `readJsonBody` turns bad JSON into `{}`, a route that accepts `{}` turns a malformed body into a success: `POST /api/room/host` answers one with a plain Take host. Whole-body parsers exist for part of the surface: `parseJoinRequest` (`lib/contract/join.ts`), `parseSave` (`lib/server/media/admin-lyrics.ts`), `parseRulesPatch` and `parseJoinOrigin` (`lib/server/admin/box-settings.ts`), `parseItemOp` (`lib/server/playlists/items.ts`), `parseItemsOp` (`lib/server/crates/service.ts`), `isEmptyRequest` and `isKeepNightsRequest` (`lib/contract/nights.ts`) and `patchError` (`lib/contract/settings.ts`). Many other handlers check fields one at a time at the point of use, for example `admin/library/merge` (`requiredString(body, 'keepId')`), `room/checks/sound/heard` and `songs/[mediaId]/lyrics-report`. Unknown fields have no single rule. Refused: `admin/rules`, `admin/network`, `admin/tv-extras/[key]`, `admin/storage/clear`, `room/start`, `room/night/end`, the three empty-body exits (`room/leave`, `me/session`, `me/history`), `room/settings` at the top level (`patchError`, 400 with `detail.field`) and the model profile (`rejectedField`, `lib/contract/core/model-profile.ts`). Ignored as documented: `room/settings`' nested `tvLyrics`/`tvOnScreen` groups. Silently dropped: `parseJoinRequest` and `parseSave`. |
| **Acceptance** | **Given** malformed JSON, **when** sent to each body-reading endpoint, **then** every response says the body did not parse; none reports a missing field and none succeeds. **Given** a body carrying a field no handler reads, **then** the response either refuses it or the endpoint's contract states that unknown fields are ignored. |
| **Check** | Partial. `tests/unit/routes/api/join/join-room-identity.test.ts` (a non-object body and a wrong shape get 400 `bad_request`), `tests/unit/routes/api/me/playlists.test.ts` (`'{not json'` on `POST /api/me/playlists` gets 400) and `tests/unit/routes/api/host/host-gate.test.ts` (no content type gets 415). No test asserts that a malformed body is told it did not parse, none sweeps every reader, and none asserts the unknown-field arm per endpoint. The source-scan sibling (no handler reaches `body.<field>` before a whole-body parse, with arm-scoped slicing so a hit cannot come from a neighbour) does not exist. |
| **Priority** | **Should ship. Partly met.** The parsers on the settings, rules, join and lyrics writes make those safe already, so this is not a live exposure. The gap is the `readJsonBody` handlers, whose degrade-to-`{}` is how `POST /api/room/host` accepts a malformed body. |

> **Recommendation (not decided).** Do not add a validation library. Finish the pattern main already uses: one
> exported `parseXBody(unknown)` per endpoint, returning a typed value or a refusal, called once at the top (as
> `parseJoinRequest`, `parseSave` and `parseRulesPatch` are). Give a malformed body its own refusal, for example
> `400 bad_json`, rather than letting `readJsonBody` turn it into `{}`. Then write one unknown-field rule into
> `docs/SERVER.md`.

---

### XR-API-06 — A field the endpoint accepts is used, or the request is refused

| Field | Content |
| --- | --- |
| **Statement** | No endpoint answers 2xx to a request whose payload it discarded. Where a body field is read and then not carried through to the work it names, the endpoint refuses the request and says why. |
| **Surfaces** | Admin. A-12's song page (`routes/admin/library/[mediaId]/+page.svelte`) mounts `lib/admin/song-fix/LyricsFix.svelte`, whose Save calls `LyricsSaves.save(mediaId, edit)` (`lib/admin/lyrics.ts`), which sends the changed lines to `PUT /api/admin/library/{mediaId}/lyrics`; `tests/unit/lib/admin/lyrics.test.ts` pins that a refused save resolves `false`. TV exempt. |
| **Rationale** | A 200 with a job id is the strongest promise this API makes. A host who corrects a song's words, receives that promise, and then watches the same wrong lyrics scroll past on the TV has been told by the product that it did the thing it did not do. |
| **Source** | Cited. **The one known instance, typed-in lyrics, is fixed end to end.** A-12 sends `PUT /api/admin/library/{mediaId}/lyrics` with `{ source?, offsetMs?, lines?: { index, text }[], rev? }` (`routes/api/admin/library/[mediaId]/lyrics/+server.ts`). `parseSave` (`lib/server/media/admin-lyrics.ts`) refuses a wrong shape as `400 bad_request`. `applySave` applies the line edits over the shown lines (`applyEdits`) and cleans them with `parseEditLines` (`lib/server/jobs/lyrics-edit.ts`); edits that leave no words are refused `400` with `detail.reason: 'no-text'`. Otherwise the lines go to `requestLyricsEdit`, which pins `editLyricsRef(mediaId, rev)`, a new name per change, as `media.lyricsOverrideRef` and stores the words as `media.lyricsOverrideText`. `settleLyrics` (`lib/server/media/admin-library-app.ts`) persists the media with `app.media.upsert`; `MediaRepository` writes the `lyrics_override_text` column (`lib/server/db/schema.ts`, `lib/server/media/repository.ts`), and the sidecar carries `artifacts.lyricsOverrideText` (`lib/server/media/sidecar.ts`). At dispatch, `assignParams` (`lib/server/jobs/dispatch.ts`) sends `pinnedText` beside `pinnedRef` for an align job, and the worker reads it in `pin_of` (`worker/encore_worker/steps/api.py`) as the words to re-time. A source pick goes through `requestLyricsReselect` with `{ ref }` only; no route passes it `text` now. |
| **Acceptance** | **Given** a processed song and a `PUT /api/admin/library/{mediaId}/lyrics` carrying `lines` with real words, **when** the response is 2xx, **then** those exact words are retrievable as the pinned candidate before the align job is dispatched; a dispatched job whose params carry no `pinnedText` while the request changed the words falsifies it. **Given** the words cannot be carried, **then** the response is a refusal naming that, not a job id. |
| **Check** | **Exists for the lyrics save.** `tests/unit/server/jobs/lyrics-edit.test.ts` pins that `requestLyricsEdit`'s words reach `assignParams` as `pinnedText` under a new ref per change, that the same words again start no worker, and that a stale rev, an unknown song or no vocals stem is refused and changes nothing. `tests/unit/routes/api/admin/library-lyrics.test.ts` drives the route itself: line edits end in `song.lyricsOverrideText` after the route's own persist, and every wrong shape answers 400 with nothing changed. `tests/unit/server/jobs/lyrics-paste-carries-pasted-text.test.ts` still pins the older paste path through `requestLyricsReselect({ text })`, including survival through SQLite and the sidecar. The worker half is `worker/tests/test_job_params.py`. **The general rule is unpinned:** no test asserts that every field a handler reads is carried through, and no scan asserts that every job param the worker reads has a TypeScript producer. |
| **Priority** | **Partly met:** shipped for the lyrics save. The general rule is **should ship**: nothing stops the next endpoint from breaking the same promise. |

> **Decided for the lyrics save.** The words are carried on the media (`lyricsOverrideText`), not on the job: `jobs`
> has no params column, and every worker param is derived from the media at dispatch, so only the media survives a
> restart's requeue. The header of `lyrics-paste-carries-pasted-text.test.ts` states this reasoning.

---

### XR-API-07 — A request body is bounded, and the bound is declared in a tracked file

| Field | Content |
| --- | --- |
| **Statement** | The maximum accepted request body size is set explicitly in a file under version control, and every endpoint accepting free text declares its own field-level maximum. |
| **Surfaces** | Phone, where a guest posts free text: the join name, `PATCH /api/me` name, playlist and crate names, the lyrics report's `note` and `line`, username and password. Operator pages: the library title, the lyrics save's lines, the join origin. TV exempt. |
| **Rationale** | This is a box on a living-room LAN that any phone can join, so a stated cap is what stands between a caller and an arbitrarily large write. The write caps bound how often a caller writes, not how much. |
| **Source** | Cited. **Transport:** `lib/server/http/limits.ts` declares `MAX_BODY_BYTES = 1024 * 1024` for every HTTP request body ("the largest real one, an admin's lyrics save, is tens of KB") and `MAX_FRAME_BYTES` (also 1 MiB) for every `/ws` frame; `server.ts` passes them to `Bun.serve` as `maxRequestBodySize` and the websocket's `maxPayloadLength`. `limits.ts` explains why the cap sits on core's listener: the adapter's `BODY_SIZE_LIMIT` applies only in the adapter's own server, which core never runs (#3813). **Field level:** each field below declares a maximum. Over-length is refused with a generic `400 bad_request`, not a reason naming the limit, except where noted. Join and `PATCH /api/me` name: `NAME_MAX = 16` UTF-16 units (`lib/contract/join.ts`). Playlist and crate names: `NAME_MAX = 24` (`lib/server/playlists/service.ts`). Library title: `LIBRARY_TITLE_MAX = 120` (`lib/server/media/admin-library.ts`). Lyrics save: `LYRICS_EDIT_MAX_LINES = 400` lines of `LYRICS_EDIT_MAX_LINE_CHARS = 300` (`lib/server/jobs/lyrics-edit.ts`). Lyrics report: `NOTE_MAX = 140` code points for `note`; `LINE_MAX = 200` for `line`, which is **cut to 200, not refused** (`lib/server/songs/lyrics-reports.ts`). Account: `PASSWORD_MAX = 128` and `USERNAME_MAX = 24` (`lib/contract/me.ts`); the password limit is refused with a sentence naming it (`lib/server/people/accounts.ts`). Not every string field of the 58 body-reading routes has been audited. |
| **Acceptance** | **Given** the repository, **when** a reader looks for the maximum request body size, **then** they find it in a tracked file. **Given** a free-text field longer than its declared maximum, **when** posted, **then** it is refused with a reason naming the limit, rather than truncated or accepted. |
| **Check** | **Transport exists:** `tests/unit/server/body-limits.test.ts` asserts that the listener passes `maxRequestBodySize: MAX_BODY_BYTES` and the socket `maxPayloadLength: MAX_FRAME_BYTES`, that both caps sit between 256 KiB and 1 MiB, and that the adapter caps bodies only in its own server, which core does not import. A real oversized request against a running listener does not exist. **Field level, partial:** `tests/unit/routes/api/admin/library-lyrics.test.ts` (a 301-character line gets 400), `tests/unit/server/jobs/lyrics-edit.test.ts` (301 characters and 401 lines), `tests/unit/routes/api/join/join-room-identity.test.ts` (a 17-unit name gets 400, 16 is accepted), `tests/unit/routes/api/me/playlists.test.ts` (a 25-unit name) and `tests/unit/routes/api/lyrics-reports.test.ts` (the 140-code-point note; the line cut to 200). No test asserts that an over-length refusal names its limit. |
| **Priority** | **Partly met.** The body cap has shipped. **Should ship** for the rest: refusals that name the limit, and the lyrics report's `line`, which is truncated rather than refused. |

---

### XR-API-08 — A mutating request is safely retryable, or says it is not

| Field | Content |
| --- | --- |
| **Statement** | Every state-changing HTTP endpoint either accepts a client-supplied idempotency key and answers a repeat of the same key identically, or documents that a retry is unsafe and what the caller should do instead. |
| **Surfaces** | Phone (join, me, playlists, crates, `room/*`, lyrics reports, process); operator pages (`api/admin/*`, the library DELETE among them). TV exempt. |
| **Rationale** | These requests come from phones on domestic Wi-Fi, where a lost response is indistinguishable from a lost request. The websocket path solved this with a ledger; over HTTP only join and playlist item ops have a key. |
| **Source** | `DERIVED` by comparison with the websocket seam, cited per endpoint. **Model:** the queue's op path refuses a frame without a client op id (`lib/server/realtime/hub.ts`, `'missing clientOpId'`), backed by a record-on-check `seenOp` and a non-recording `hasOp`. **Keyed over HTTP (2 endpoints):** `POST /api/join` is idempotent by the body's `opId` for 10 minutes (`JOIN_OP_MS`, `lib/server/singers/join-request.ts`): a repeat from the same caller gets the first answer and its session cookie and makes no second singer, and `JoinView.svelte` mints one `opId` on the first tap and reuses it on Try again. `PUT /api/me/playlists/{id}/items` takes `Idempotency-Key`, refuses a missing one with 400, and answers a repeat within `ITEMS_TTL_MS` (10 min) with the first reply (`lib/server/playlists/items.ts`). **Idempotent by construction:** `POST /api/process` dedupes a repeat to the same live job (`lib/server/jobs/process.ts`); `POST /api/room/leave` is documented idempotent; the lyrics save carries `rev`, and the same words again start no worker. **Documented not idempotent:** `POST /api/me/playlists/{id}/add-all` ("Not idempotent: the client refuses it offline"). **Neither keyed nor documented:** `DELETE /api/admin/library/{mediaId}`, which replaced the old `delete-media` (`tests/unit/routes/api/admin/library.test.ts` asserts the old path is gone). It schedules the delete with a 10 s Undo window (`DELETE_UNDO_MS`, `lib/contract/core/types.ts`) and answers a signed `undo` token for `POST …/restore`. A repeat inside the window answers `404 not_found`, because `librarySong` excludes a pending delete, and the admin page shows it as a failure; if the first response was lost, its `undo` token is lost with it. A repeated `restore` answers `410 undo_expired`. The other mutating handlers (102 in all, by grep for exported `POST`/`PUT`/`PATCH`/`DELETE`) have not been audited for retry behaviour. |
| **Acceptance** | **Given** any state-changing endpoint and a request sent twice with the same idempotency key, **when** both responses are compared, **then** they are identical and the state matches one application. For an endpoint documented as non-retryable, its contract says so and names the caller's remedy. |
| **Check** | **Exists for the two keyed endpoints.** `tests/unit/routes/api/join/join-room-identity.test.ts` (a repeat of the same `opId` within 10 min returns the same result and makes no second singer; a known `opId` is no credential). `tests/unit/routes/api/me/playlist-items.test.ts` (the same `Idempotency-Key` gets the first reply and applies once; a missing key gets 400). `tests/unit/server/jobs/lyrics-edit.test.ts` pins that the same words again start no worker. **A replay test for the library DELETE does not exist**; `tests/unit/routes/api/admin/library.test.ts` covers the undo and a repeated restore, not a repeated DELETE. Read `hub.ts`'s `hasOp`/`seenOp` note before writing one: recording on the check is the mistake a naive HTTP ledger would repeat. |
| **Priority** | **Should ship. Partly met.** The case is `DELETE /api/admin/library/{mediaId}`: it is the destructive endpoint, and it has neither a key nor a documented retry contract. A retry after a lost response reads as a failure while the delete goes ahead, and loses the only Undo token. The 10 s window narrows the harm but does not close it. The rest is tidiness. |

> **Recommendation (not decided).** Do not fit a general idempotency layer. Write the contract down in
> `docs/SERVER.md`: join and playlist item ops are keyed; process, leave and the lyrics save are safe by construction;
> add-all is not retryable. Then make the library DELETE's repeat inside the window answer the first answer (the same
> `undo`) instead of 404, or give it an `Idempotency-Key` as playlist items have.

---

## Group C — What an unjoined caller may do and learn

**The open surface.** Of 158 exported handlers in `routes/api` (by grep for exported `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/
`DELETE`; 74 under `admin/`, 84 outside it), a handler counts as gated when it refuses a caller with no session before
doing any work. Ten are open: the admin door (`GET`/`POST /api/admin/session`) and eight outside admin —
`POST /api/account/login`, `POST /api/account/reset`, `POST /api/join`, `GET /api/join/{code}`, `GET /api/library`,
`GET /api/settings`, `GET /api/tv/turns/{turnId}/lyrics` and `GET /api/room/ended`.

### XR-API-09 — An unauthenticated read performs no durable write

| Field | Content |
| --- | --- |
| **Statement** | An endpoint reachable without a session performs no durable write, or its write is stated in the endpoint's own contract and in every other document that describes it. |
| **Surfaces** | Phone: the join screens (`GET /api/join/{code}` from `lib/client/join/find.ts` and `routes/(moment)/join/[code]/+page.server.ts`, `POST /api/join` from `JoinView.svelte`, login and reset from `LoginSheet.svelte`) and the cold load of /ended (`routes/(moment)/ended/+page.svelte`). TV: the lyrics of the turn on stage. Admin sign-in: `/api/admin/session`. No app screen calls `GET /api/library` or `GET /api/settings`. |
| **Rationale** | "Unauthenticated and read-only" is the sentence that makes leaving an endpoint ungated defensible. A file that says it about an endpoint that writes, or that compares itself to one that is no longer open, rests the open surface on a claim the code does not support. |
| **Source** | Cited, handler by handler. `GET /api/library`: no durable write; it re-seeds the in-memory catalog (`hydrateMediaCatalog`, `lib/server/media/repository.ts`). Its header still says "Read-only and unauthenticated, like /api/search", and the comparison is false: `GET /api/search` answers `401 not_joined` before it asks any source or writes any row (#3811). `GET /api/settings` and `GET /api/tv/turns/{turnId}/lyrics`: read only. `GET /api/join/{code}`: no write for a caller with no cookies; with a device cookie, `readDevice` → `PeopleRepository.byDevice` can end a rotated token's grace, a durable write keyed on a credential the caller holds. `GET /api/room/ended`: first calls `settleNightEnd` (`lib/server/nights/night-end.ts`), which closes a night whose Undo window has run out (removing waiting turns and rotating the code), as the window's own timer would; neither the route header nor `ended-view.ts` mentions it. `POST /api/account/login` and `/reset`: a failure against an existing username durably writes `failed_count`/`locked_until` (`setLoginFailures`, `lib/server/people/accounts.ts`), stated in `docs/SERVER.md` ("Saved accounts") but not in either route header; a success writes a device row, which both headers state. `POST /api/join`: mints a singer row, stated. `GET /api/admin/session`: no write. `POST /api/admin/session`: writes an admin-session row only for the right key, stated. |
| **Acceptance** | **Given** each endpoint reachable with no session cookie, **when** it is called and the media, singers, people and nights tables are compared before and after, **then** either no row changed, or the endpoint's header and every document describing it say that it writes; a file that calls a writing endpoint read-only, or compares itself to a gated endpoint as "unauthenticated", falsifies it. |
| **Check** | Behavioural for one route: `tests/unit/routes/api/search-auth.test.ts` (no session: 401 before any online source is asked or any row is written). A before/after table snapshot for the other open handlers **does not exist**, nor does a scan of their headers. |
| **Priority** | **Should ship. Partly met.** The case this row was written for, `/api/search`, is closed and tested. Every remaining write is deliberate and benign; what is left is wording: correct `library/+server.ts`'s header, and state the lockout write in the `account/login` and `account/reset` headers and `settleNightEnd` on `GET /api/room/ended`. |

---

### XR-API-10 — Work an unjoined caller can cause is bounded

| Field | Content |
| --- | --- |
| **Statement** | Every endpoint reachable without a session has a stated bound on the work one caller may cause (subprocesses spawned, rows written, disk consumed), or states "no bound" as an explicit answer with its reasoning. |
| **Surfaces** | Phone: join, join preview, login, reset, /ended. TV: stage lyrics. Admin sign-in. Not tied to a screen: `GET /api/library` and `GET /api/settings`. |
| **Rationale** | `POST /api/join` is itself open, so being a joined singer is not a resource control. What matters on this box is the work a caller can cause in a loop before it has a session. |
| **Source** | Cited. **Bounded.** `POST /api/join`: per address, 10 tries with one back every 6 s (`joinRateLimit`, `lib/server/singers/join-request.ts`), taken before the body is read; loopback is exempt only in a fixture build, and a same-box proxy is warned about. Seats are capped per room by `maxPhones` (`roomFull`, `lib/server/singers/join.ts`; default 20, 0 means no cap, `ENCORE_MAX_PHONES` overrides), past which the answer is `409 room_full`; retries are idempotent by `opId` in a ledger capped at 2,000 (`JOIN_OPS_MAX`). Singer rows have no lifetime cap beyond the join rate. `GET /api/join/{code}`: 30 a minute per address (`PREVIEW_PER_MINUTE`), over a code space of 31^6 (`lib/contract/core/room-code.ts`). `POST /api/account/login` and `/reset`: the per-address bucket (10, one back every 6 s), and each username locks after 5 failures (`LOCK_AFTER`), for 1 min doubling to 15; so an unjoined caller who knows a username can keep that login locked, which SERVER.md accepts because a live reset code passes the lock. Every address-keyed map is bounded at 4,096 keys, oldest evicted (`MAX_TRACKED`). Every request body is capped at 1 MiB (`XR-API-07`). **Decided not to bound:** `POST /api/admin/session` has no per-address lockout ("it could not slow guessing without locking out an admin behind a guest's NAT", D-30 R20, in the handler); key length is the defence, at least 24 characters (`ADMIN_TOKEN_MIN`) or 32 random bytes when generated (`lib/server/host-key.ts`). **No bound and no stated decision:** `GET /api/library` (reads and gzips the whole ready catalog per call, which its own comment puts at ~800 KB at 500 songs), `GET /api/settings`, `GET /api/tv/turns/{turnId}/lyrics` and `GET /api/room/ended`. Search's subprocess fan-out, which this row was first written about, now needs a session (#3811) and is bucketed per singer at 20 in 10 s (`takeSearch`, `lib/server/songs/http.ts`). |
| **Acceptance** | **Given** each unauthenticated endpoint, **when** a reader asks what one caller can cause in a loop, **then** they find a stated bound or a stated decision not to bound it; **and given** a stated bound of N, **when** a caller exceeds it, **then** the response is `429 rate_limited` with `Retry-After`, and the work is not done. |
| **Check** | Per-bound unit tests with an injected clock: `tests/unit/routes/api/join/rate-limit.test.ts`, `tests/unit/routes/api/join/preview.test.ts` (the 31st preview is 429), `tests/unit/routes/api/join/room-cap.test.ts`, `tests/unit/routes/api/account/accounts.test.ts` (lockout, and 10 tries per address), `tests/unit/routes/api/account/reset-code.test.ts`, `tests/unit/routes/api/host/host-gate.test.ts` (wrong keys never lock the right one out), `tests/unit/server/body-limits.test.ts`, `tests/unit/server/http/with-caller.test.ts`. A check that every open handler has a stated bound or a stated "no bound" **does not exist**. |
| **Priority** | **Should ship** as a written decision for the four unbounded GETs; **not** ship-blocking as a mechanism, since the threat is a phone on the party's own Wi-Fi. **Partly met:** every open endpoint that writes or spawns has a bound, or a recorded decision not to have one. |

> **Recommendation (not decided).** State "no bound, by design" for `GET /api/settings`,
> `/api/tv/turns/{turnId}/lyrics` and `/api/room/ended` (small, fixed work). Then either bound `GET /api/library` or
> put it behind a session, as `XR-API-11` suggests.

---

### XR-API-11 — What an ungated endpoint reveals is bounded by what the room can already see

| Field | Content |
| --- | --- |
| **Statement** | An endpoint reachable without a session discloses nothing a person in the room could not already read off the TV. Where it discloses more, the excess is enumerated and its acceptance is dated and attributed. |
| **Surfaces** | Phone: join screens, /ended. TV: stage lyrics, which is the reference standard. Not tied to a screen: `GET /api/library`, `GET /api/settings`. |
| **Rationale** | "Anyone on the LAN can see the room anyway" holds only as far as the shared display goes. Model names, storage refs and the deployment configuration are not on the wall, so they need their own decision. |
| **Source** | Cited. **Within the TV's bound or the caller's own:** `GET /api/tv/turns/{turnId}/lyrics` serves only the turn on stage (`403` otherwise, #3840). `GET /api/join/{code}` needs the room code shown on the TV, and returns tonight's names, taken slots, the number here, the on-stage singer's first name, `full`/`cap`, and `you` read from the phone's own cookies. `GET /api/room/ended` answers `404` to a caller who was in no night. Login and reset give one identical failure answer. `GET /api/admin/session` returns only `signedIn: false`. **Closed:** no `/api/metrics`, `/api/stats` or `room-preview` route exists; metrics are `/api/admin/metrics*`, admin-only; `GET /api/audit/[mediaId]` answers `401` to anyone neither joined nor the host, and a joined guest gets the catalog row only (#4569). **Beyond the TV, with no acceptance anywhere:** (a) `GET /api/settings` returns the whole `EffectiveSettings`: `joinOrigin`, `maxProcessesPerSinger`, `maxPhones`, this room's settings, and the model profile (separator engine and model, aligner, ASR model and compute type, fetcher, concurrency, `maxQualityRank`, `preferGpuForStems`, `cpuFallbackAfterSec`; `lib/contract/core/model-profile.ts`). No comment says why it is open, and `GET /api/room/settings` answers `401` to a cookieless caller that this route hands the same room settings. (b) `GET /api/library` returns every ready song's `Media` row, including media-store refs (`originalRef`, `instrumentalRef`, `vocalsRef`, `guideMixRef`, `lyricsRef`, `lyricsOverrideRef`), `lyricsOverrideText` and the separator engine and model, plus songs in flight with progress and ETA; a surprise song is masked (`maskLibrary`). `routes/media/[...path]/+server.ts` serves those refs with no session, so the library plus `/media` gives any LAN caller every ready song's audio and lyrics, further than the TV lyrics route's rule that no other turn's words are served. |
| **Acceptance** | **Given** each endpoint reachable with no session, **when** its response is compared with what the TV renders, **then** every field beyond that set appears in a published, dated acceptance; an ungated endpoint that discloses the model profile or a media ref with no such acceptance falsifies it. |
| **Check** | Route-level only: `tests/unit/routes/api/tv/turn-lyrics.test.ts`, `tests/unit/routes/api/audit/[mediaId]/handler.test.ts`, `tests/unit/routes/api/join/preview.test.ts`. A scan that every open handler under `routes/api/**` appears in this document's acceptance list **does not exist**. |
| **Priority** | **Should ship. Partly met:** the metrics and audit exposures are gone (proposal 30, PR 1; #4569). Open: `GET /api/settings` and `GET /api/library`. On a self-hosted box, the record is what lets an operator who has not read the source decide whether to bind to a trusted interface. |

> **Recommendation (not decided).** No app screen reads either route, so gate both behind a session or an admin
> session, or record a dated acceptance here. Gating `/api/library` would break Playwright specs that fetch it with no
> cookies (`tests/playwright/specs/flow/fuzz.spec.ts`, `probe/p10-tv-seat.spec.ts`). The `/media` route is outside
> `routes/api` and belongs in [01-media.md](01-media.md).

---

## Group D — Verification

### XR-API-12 — Every route's auth posture is pinned by a guard scoped to that route

| Field | Content |
| --- | --- |
| **Statement** | Every handler under `routes/api/**` has its auth posture (ungated, session-required, admin-only or room-control) asserted by a test scoped to **that handler**, so deleting a gate fails a test that names the route. Named exemptions: none. An ungated route is pinned as deliberately ungated. |
| **Surfaces** | None (project artefact). Governs the evidence for every row above. |
| **Rationale** | A gate that no test asserts is protected only by the next reader noticing it. The admin subtree shows this can be held from the filesystem; the other 72 files are not. |
| **Source** | `DERIVED` by enumeration (see "The open surface" above): 134 route files and 158 handlers, 62 files and 74 handlers under `api/admin/`, 72 files and 84 handlers outside it. **Admin:** `needsAdmin` in `src/hooks.server.ts` keys on the matched route id, and each handler also runs `requireAdmin` (`lib/server/host-gate.ts`); only the door is open. **Outside admin:** 76 handlers are session-gated (some also accept an admin session: search, audit, people, room checks, the `part=library` arm of `/api/songs/search`), through the `withCaller` families (`asCaller`, `asHistoryCaller`, `asJoined`, `hostWrite`) and direct checks (`joinedSinger`, `bySessionToken`, `historyOwner`, `peopleActor`, `roomGate`), so there is no single choke point; 8 are open. `POST /api/me/keep` refuses a cookieless caller with `403 forbidden`, not `401`. On the websocket side, `ENTRY_OP_GATE` in `lib/server/realtime/hub.ts` is declared `satisfies Record<EntryMutatingOp, …>`, and `tests/unit/server/realtime/queue-own-entry-ownership.test.ts` pins it. |
| **Acceptance** | **Given** each handler, **when** its auth gate is deleted, inverted, or replaced with a gate for a different condition, **then** a test fails naming that route and method. **Given** a new file added under `routes/api/`, **then** a test fails until its posture is declared. |
| **Check** | **Admin subtree: exists.** `tests/unit/routes/admin/route-walk.test.ts` walks `src/routes/api/admin` from disk, finds every exported method, and asserts `401 not_joined` signed out and `403 admin_only` for a joined guest, at the hook and in the handler separately; it exempts only the door by name and keeps non-vacuity floors. `tests/unit/routes/admin/gate.test.ts` does the same for every admin GET. **Outside admin: does not exist.** Many route tests assert a single 401 by hand, but none derives its subjects from the filesystem, no declared posture list exists, and nothing asserts that `GET /api/library` or `GET /api/settings` is open on purpose. The pattern to copy is `route-walk.test.ts`'s walk, with a declared posture per route id and method. |
| **Priority** | **Ship-blocking** for the 72 files outside `api/admin/`: `XR-API-11` ratifies routes as open, and that holds only if something fails when a gate moves. **Partly met** (met for `api/admin/**`). |

> **Mutation discipline.** The evidence is "I deleted one route's gate and exactly one test failed, naming that route",
> reported as two numbers. In `route-walk.test.ts`, removing one handler's `requireAdmin` should fail only that
> handler's `handler <METHOD> <id>` assertions, because the hook still refuses.

---

## (a) Requirements deliberately NOT written, and why

1. **Session-cookie attributes.** Enforced, and **unpinned for the singer cookie.** The live writer is
   `setSessionCookie` in `lib/server/singers/session-cookie.ts`: `Path=/`, `HttpOnly`, `SameSite=Lax`, a 30-day
   `Max-Age`, and `Secure` from `publicOriginIsHttps()` (tested in `tests/unit/server/public-origin.test.ts`); the
   clear in `routes/api/room/leave/+server.ts` uses the same `path` and `secure` (#3891). The device cookie's
   attributes are asserted (`tests/unit/routes/api/me/keep-me.test.ts`, `tests/unit/routes/api/account/accounts.test.ts`)
   and so are the admin cookie's (`tests/unit/routes/api/host/host-gate.test.ts`); nothing asserts the singer cookie's,
   and the `session-cookie-attributes.test.ts` that `tests/unit/server/singers/repository.test.ts` points to does not
   exist. `setSessionCookie` takes `Pick<Cookies, 'set'>`, so a fake jar can record its options, as the keep-me tests
   already do.
2. **Room-scoping of HTTP reads.** `lib/server/realtime/room-scope.ts` centralises tenancy, `joinedSinger` in
   `lib/server/host-gate.ts` treats a session from another room as no one, and `join/+server.ts` records why the session
   token is the scope token and why a room is never read from a value the client sends. Stated, enforced, and better
   argued there than a new row would argue it.
3. **The authority policy for any capability.** Decided in one place, `can()` in `lib/server/capabilities.ts`, with
   its truth table pinned by `tests/unit/server/capabilities.test.ts`; room controls go through `roomGate`
   (`lib/server/rooms/room-gate.ts`). `XR-API-03` takes only the **HTTP expression** of a refusal.
4. **A `days` clamping requirement.** `clampDays` is shared (`lib/contract/core/days-window.ts`), its caller passes an
   explicit `max: 180` (`lib/server/jobs/admin-metrics-request.ts`), and `tests/unit/routes/api/days-clamp.test.ts`
   covers it.
5. **A latency or timeout budget per endpoint.** No source prescribes one for a LAN box, and inventing a number would
   present a choice as a finding. The remaining upstream bound sits behind gated search: the yt-dlp kill budget
   (`lib/server/media/ytdlp.ts`, `spawn-capture.ts`).
6. **CORS, CSRF or an origin check.** Stated and enforced. `src/hooks.server.ts` refuses every unsafe method on every
   path with `403` unless it comes from our origin, and with `415` unless its body is JSON (`lib/server/http/same-origin.ts`,
   shared with `/ws`; `docs/SERVER.md`, "Requests from other sites"), pinned by `tests/unit/server/http/same-origin.test.ts`
   and `host-gate.test.ts`. A non-browser caller sends no `Origin` and passes by design, so what such a caller on the
   LAN may do remains `XR-API-10` and `XR-API-11`.
7. **A versioning or deprecation rule for the surface.** The client and server ship as one artefact from one
   repository, and there is no third-party consumer; `tests/unit/server/ws/two-phones-tv.test.ts` ("no path under
   /api/ is versioned") pins the absence of versioning. Worth revisiting the day anything but this app's own pages
   calls these endpoints.
