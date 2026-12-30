# Outside lists: the provider interface

> **Purpose.** Why outside lists (#6103) are built as one interface with many small adapters, what an adapter
> may and may not do, and what the host guarantees for every provider alike. The rules and routes are
> [`../SERVER.md#outside-lists`](../SERVER.md#outside-lists); this document explains the shape they rest on.
>
> Code: the lists service, `lists/` (the adapter interface, the adapters, the host, the catalog, the matcher's test,
> the YouTube Music lookups with their queue and cache, and its own API), and core's `core/src/lib/server/lists/`
> (its client of that API, the library check, and the song a match becomes). Wire types:
> `core/src/lib/contract/lists.ts`.

## 1. The problem the shape solves

Providers hand out lists in three shapes: a playlist object with an id (a Deezer editorial playlist), a chart
with no playlist behind it (Deezer's genre charts), and a query that only exists when asked (Last.fm's top
tracks for a tag or a country). Their terms differ more than their shapes: one allows no local copy, one
excludes artwork, one asks for a link on every track, one needs a key and a paid account.

The design keeps all of that in **data an adapter declares**, and all behaviour in **one host** that reads it.
An adapter is a parser. Adding a provider, or a provider changing its terms, is one file's edit; no route,
cache, limiter, matcher or setting changes.

## 2. Every list is a `ListRef`

A list is `<provider>:<key>`. The key is the adapter's own: `playlist:1234` for a real playlist, `tag:k-pop`
or `geo:JP` for a virtual one. The host never asks which: it routes the id to the adapter named before the
colon and hands it the rest. A virtual list costs nothing to offer, since it is made when opened.

## 3. What an adapter is

One module in `lists/src/providers/` exporting `provider: ListProvider` (`lists/src/types.ts`):

| Part                | What it declares                                                                             | Who reads it                       |
| ------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------- |
| `info.hosts`        | the only hosts it may reach, https only                                                      | the host's one request path        |
| `info.capabilities` | its kinds, whether it makes lists by tag or country, what ids its tracks carry               | browse, the party setting, matcher |
| `info.auth`         | key kind, the env names it may read, whether it is required, what an optional key unlocks    | admin, options, the host           |
| `info.limits`       | the provider's published rate and month budget                                               | the limiter                        |
| `info.terms`        | how long a list may be kept, whether to disk, a byte cap, images, attribution, the terms URL | the cache, every answer            |
| `browse(q, ctx)`    | the lists it offers for a kind, country or tag                                               | `ListsService.browse`              |
| `tracks(key, ctx)`  | one list's tracks in order, or null for a key it does not serve                              | `ListsService.detail`              |

An adapter **never calls `fetch`**. It gets a `ProviderCtx` with `get(url)`, which only reaches `info.hosts`,
and `key(name)`, which only reads `info.auth.env`. It throws `ProviderError` with a reason (`rate_limited`,
`down`, `refused`, `no_key`) and the host decides what that means. Core's `registry.ts` finds every module in
the folder with one `import.meta.glob`, so nothing lists them by hand.

## 4. What the host guarantees

For every provider alike (`lists/src/host.ts`, `lists/src/catalog.ts`):

- **Reach.** One request path, https only, to `info.hosts` only, no redirects, a size cap and a timeout. A list id
  comes from a phone, so this is what keeps a phone from pointing the box anywhere else.
- **Limits.** Calls spaced under the published rate; a refusal backs off; a month budget near its end stops
  asking until the next UTC month. A provider with no published limit gets a low fixed rate and backs off when
  refused. The service keeps the month counts in `budget.json`, so a restart doesn't reset them.
- **Terms.** The cache is per provider, fresh for `listTtlSec`, under `maxCacheBytes`, and in memory only unless
  the terms say `persist`. Then the service also keeps it in `lists-cache.json`, and for `staleSec` past its
  freshness serves the last good copy, marked `stale`, while the provider can't answer (ListenBrainz, CC0: a
  week). Past that, or for any other provider, a provider that is down is a `503` and one holding off a `429`,
  never a stale list. Art is dropped where `images` is false. Attribution rides on every list.
- **Failure is local.** A provider that fails is left out of a browse; the others answer. Its last failure is the
  admin's `health`.
- **Off by default.** Every provider is off until an admin turns it on (`lists_on`), so an operator reads its
  terms first. A required key that is missing keeps it out.

## 5. One matcher, whatever the provider

An outside track is only a title, an artist and maybe a length, ISRC or MBID. The matcher turns it into a song the
box can make, or a miss: the library first (core's `matcher.ts`: MBID, then the same title and artist and a length
within 5 s), then one strict YouTube Music lookup where only the top hit can match (the service's
`lists/src/lookups.ts`, behind `POST /v1/match`, with the test itself in `lists/src/match.ts`). Core makes a matched
hit a song; the service never sees the library. "The same" allows only the spellings catalogues themselves use for one song
(`lists/src/aliases.ts`, over the keys in `lists/src/text.ts` that core's "Same song?" shares): a release tail such as " - Explicit Ver." or
" - 2006 Remaster" (never a remix, live take, edit or language version), either side of a bilingual "原題 - Title",
a Hangul title in Revised Romanization, and a credit that bills the other's first-billed artist ("V with Park Hyo
Shin" and "V & Park Hyo Shin"; "정국 (Jung Kook)" carries its alias). Both titles must name the same takes, in
brackets as after " - ": "(English Ver.)", "(Live)" or "(Remix)" on one side only is another recording. A band's
own name is not a billing: "AC/DC" (no spaces) stays whole, and a second-billed name counts only on a two-name
credit, so "Fire" never matches "Earth, Wind & Fire". There is no similarity score. The answer is kept 30 days by
a hash of artist, title and length bucket, with the YouTube Music hit when it matched, never the provider's names. **A miss carries no `song`**, so nothing
can add it.

**Measured on lists 1-7** (6 Deezer, 1 ListenBrainz; 350 tracks; the tracks themselves are not kept in the
repo): 324 of 350 matched (92.6%). A hand check of 100 distinct matches, spread evenly over the 7 lists, found
**0 wrong**. The first pass found 1 wrong, a bracketed language version, which led to the take rule above. That
rule costs 2 matches where only one side names the take. Only 1 of the 100 has a CJK title, so **the bar's "at
least 40 CJK" part and the 70% bar for each CJK list are still pending lists 8-20**, which need the Last.fm and
ListenBrainz keys.

## 6. The party setting comes from capabilities

Which shelves Discover shows is a room setting, open to everyone (`RoomSettings.listShelves`: kinds, countries,
tags). What it can offer is derived, not configured: `GET /api/lists/options` is the union of the capabilities
of the providers that are on, with a kind an unset optional key unlocks left out. A country asks only providers
that make lists by country, a tag only those that make them by tag, so a shelf named "Japan" never fills with a
provider's unrelated charts. A pick no provider answers today is kept, and comes back when one does.

## 7. Invariants

| Invariant                                                                  | Why                                                      | Held by                                               |
| -------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| A provider is one module; nothing else names it                            | adding or dropping one must not touch routes or settings | `service.test.ts` "a fourth provider is one module"   |
| An adapter reaches only its own `hosts`, over https                        | list ids come from phones                                | `host.test.ts`                                        |
| Nothing of a `persist: false` provider is written to disk                  | Deezer and Last.fm allow no local copy                   | `persist.test.ts`, `lookups.test.ts` (hashes as keys) |
| A stale list only with `persist`, within `staleSec`, and marked `stale`    | a copy only where the terms allow keeping one            | `persist.test.ts`                                     |
| One provider's 429 backs it off alone; the others keep answering           | one provider's limit must not empty Discover             | `service.test.ts` "429", `host.test.ts`               |
| No art where `images` is false; attribution on every list                  | Last.fm's terms                                          | `service.test.ts`                                     |
| A miss or a pending track carries no `song`                                | a wrong song on a list is worse than a gap               | `service.test.ts`, probe `lists-miss.spec.ts`         |
| With no network, lists are empty or `503`, never a hang, and the room runs | a box is often offline                                   | probe `lists-no-network.spec.ts`                      |
| Every provider is off until an admin turns it on                           | the operator accepts each provider's terms               | `service.test.ts`, `lists.test.ts`                    |
| The party setting offers only what an on provider can answer               | a choice that can never fill is a broken control         | `service.test.ts` "options", "shelves"                |

## 8. Not here

The service split (#6104) moves this code, unchanged, into its own process. Its first slice made `lists/` a package
of its own, with no dependencies and its own CI job (`lists` in core-gate); core imports it by relative path and the
core image copies its source. The second moved the provider side of core's service into `lists/src/catalog.ts`
(core wraps it and matches the tracks) and gave the service its own process and API
([`SERVER.md`](../SERVER.md#the-lists-services-api-6104)), private and token-gated. The third starts it from compose
(on compose's network only, no published port) and `dev.sh` (loopback), and points core at it with `ENCORE_LISTS_URL`
(`core/src/lib/server/lists/client.ts`); unset, core runs the catalog in process as before. The fourth moved the
lookup queue, the match cache (out of core's database, into the service's `matches.json`) and the YouTube Music
search behind `/v1/match`. The fifth keeps the `persist` providers' lists and the month counts on disk, serves a
stale copy where the terms allow, answers a provider holding off with `429` and `Retry-After`, and adds
`/v1/lists/{id}/matched` for a client with no library of its own. Smart and generated lists (#6105)
are built on the same adapters. Which providers ship is the owner's choice per provider; the others in the
issue are sketches.
