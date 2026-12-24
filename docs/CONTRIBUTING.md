# Contributing

Work is tracked in [GitHub issues](https://github.com/EncoreKaraoke/Encore/issues). Every proposal, follow-up and
bug gets an issue first, and every pull request names the issue it closes with `Closes #N` in its description.
The issue templates and the pull request template in [`.github/`](../.github/) carry the fields a reviewer
reads.

## Where things are written down

Docs are where design, behaviour, protocols and rationale live, because a doc is one place to update and
review. Code comments are not documentation.

| Area                                                 | Doc                                                                                                              |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| How the whole system works                           | [`ARCHITECTURE.md`](ARCHITECTURE.md)                                                                             |
| Subsystem contracts: media, HTTP API, jobs           | [`arch/01-media.md`](arch/01-media.md), [`arch/02-api.md`](arch/02-api.md), [`arch/03-jobs.md`](arch/03-jobs.md) |
| Server, job pipeline and the shared contract's rules | [`SERVER.md`](SERVER.md)                                                                                         |
| The worker: separation, publishing, transport        | [`arch/05-worker.md`](arch/05-worker.md), [`../worker/README.md`](../worker/README.md)                           |
| Lyrics timing                                        | [`arch/04-alignment.md`](arch/04-alignment.md)                                                                   |
| Phone and TV UI rules                                | [`FRONTEND.md`](FRONTEND.md), [`UI-DESIGN.md`](UI-DESIGN.md), [`UI-TENETS.md`](UI-TENETS.md)                     |
| Where a file goes                                    | [`LAYOUT.md`](LAYOUT.md)                                                                                         |
| Tests and the Chromium suite                         | [`TESTS.md`](TESTS.md), [`E2E.md`](E2E.md)                                                                       |
| Running and deploying                                | [`../README.md`](../README.md), [`deploy/README.md`](deploy/README.md), [`deploy/WSL2.md`](deploy/WSL2.md)       |

## Comments

- A comment explains a non-obvious _why_ in one or two lines. If it needs more, the explanation belongs in the
  doc for that area, and the comment can name the doc's section.
- No history or changelog in comments: no "was X before", PR numbers, review rounds or dates. Git keeps that.
- Name the thing a comment refers to (a function, a selector, a token), never a line number in another file.

## Database schema

- There are no migrations: `core/drizzle/` is one `0000_baseline.sql` ([SERVER.md](SERVER.md#schema-and-migrations)).
  A schema change edits `core/src/lib/server/db/schema.ts` in place and runs `bun run db:generate` in `core/`,
  which rebuilds the baseline. Never hand-edit the baseline. When two open pull requests change the schema, the
  second rebases and runs `bun run db:generate` again, rather than merging the SQL by hand.
- A database from an older schema can't be upgraded: core refuses to start on it with "This database was made
  from an older Encore schema", and deletes nothing. Run `bun run db:reset` in `core/` to remake the dev
  database, or delete your data folder (under `dev.sh` or Docker, `.encore/data`, `$ENCORE_HOME/data` or
  `$ENCORE_DATA_VOLUME`) and start again.

## Before you push

Run `bun run check:fast` in `core/`. It checks only what your branch changed against `origin/main`
(`--base <ref>` picks another base) and stops at the first failure:

1. prettier and ESLint on the changed files under `core/`;
2. the unit tests that name a changed file, by its import path (for example `lib/server/queue`), or by its
   file name for anything that isn't code (for example `compose.yaml`), plus any changed test;
3. `bun run cosmetic`, the raw-value ratchet (`core/design/tokens/README.md`);
4. the full `bun run typecheck`.

A deleted file picks no tests. The typecheck still catches a test that imports it, but a test that reads it by
path fails only in the full suite. Changes under
`worker/` aren't checked: the run says `worker NOT checked` instead of `all green`, and the worker gates in the
README's dev notes cover them. CI still runs every gate in full, so a test that reads a file by some other path
is caught there.

`bun run lint` runs ESLint twice: once over `.ts` and `.mjs` with four workers, and once over `.svelte`. Linting
both kinds in one run made the type-aware rules rebuild the TypeScript program for almost every file. A cold
lint took about 27 minutes that way, and takes about a minute split. Each run has its own cache file
(`.eslintcache` and `.eslintcache-svelte`). The cache isn't shared across worktrees, because it is keyed by
absolute path. Don't raise `--concurrency` to `auto`: every worker builds its own TypeScript program, and on
a large machine the workers run out of memory.

## Every pull request

- Says `Closes #N` for its issue.
- Has been through the [self-review checklist](PR-CHECKLIST.md) for the areas it touches, and names those areas.
- Updates the docs it makes stale, or says why none are.
- Adds no new long comment blocks.
- Passes the gates in the [README](../README.md#testing-and-ci) with no new failures against `main`. A UI change also
  carries phone and TV frames and the [UI checklist](UI-CHECKLIST.md).

Reviewers check the docs and comment lines on every pull request, and the docs get a sweep once a week for
anything that has drifted from the code. They read every check run on the head, the advisory ones included: a
ready PR that touches phone or TV UI, room logic or the probes gets its `probes` run by itself
([E2E.md](E2E.md#probes-on-github)), so nobody dispatches Probes by hand except to re-run a head.

## Merging

`main` merges through a GitHub merge queue, squashing each pull request; nothing merges into `main` directly.
Add an approved pull request to the queue only once its own checks have passed, with the pull request's "Merge when
ready" button or the GraphQL `enqueuePullRequest` mutation with `expectedHeadOid` set to the reviewed head. The
repository has auto-merge off, and `gh pr merge` then tries to turn auto-merge on instead of queueing, so it fails.
The queue builds a temporary commit of `main` plus the entries ahead of it and runs `core-gate` and `worker-gate`
on it. The entry merges when both pass, and leaves the queue when either fails or takes longer than 360 minutes to
report. Re-add an entry that timed out; a failed one needs a fix first.

In the queue each workflow runs only the fast jobs behind its gate, picked by the same path filters as a pull
request but diffed from the group's base commit: `core`, `core-lint`, `css-baseline` and `tv-bundle` in `ci.yml`,
and `worker` in `ci-worker.yml`. `ci.yml` also runs `flow-select` and `core-flow` on the flow specs the group's
diff against its base reaches (#6175), so main gets a flow result on every merge. The other Playwright jobs
(`core-parity`, `core-component`, `core-fuzz`, `core-tv`, `tv-perf`), `extras-graduation` and `gate:measured` ran
on the pull request's head when its filters matched. The
push to `main` runs `core-parity`, `core-component` and `core-tv` only for a merged PR whose head did not pass them
(`core/scripts/push-legs.mjs`), and `core-fuzz` always. Each group runs on its own `gh-readonly-queue/...` ref,
so no concurrency group cancels its runs: not a pull request's, not `main`'s, and not another group's. GitHub
itself cancels and rebuilds the groups behind an entry that fails or leaves the queue.

Every check the ruleset requires must come from a workflow with a `merge_group` trigger, or the queue waits for
it until the check timeout and drops the entry. `core/tests/unit/scripts/merge-queue.test.ts` pins both gates'
triggers and which jobs they wait for in the queue.
