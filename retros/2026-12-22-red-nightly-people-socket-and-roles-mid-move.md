# Red nightly on main: two test reads that raced the page (Dec 22)

Blameless. No merge since the last green nightly caused it. Both reds are a test reading once what the page reaches a moment later, and the nightly runs with `--retries=0`.

## What was red

The nightly on `277ccd97c` (green on `7b4fc2c70`) failed two tests, one each in suites 1 and 4:

- `flow/history-walk.spec.ts:183`, "QA-11 removed (AR-31)": a TypeError at line 193, because `/api/people` listed no "Sam" under `here`.
- `probe/tv-lyrics-defaults.spec.ts:23`, #2714: the TV's lyric roles read `prev, prev, cur, next` where `prev, cur, next, far` was expected.

#6000 (one way into realtime) was the suspect: it merged in that range and touched the TV snapshot's imports. It changes no behaviour, and both tests pass on it.

## Cause

- **history-walk.** `here` is the people with a live socket (`roomMembership` in `singers/join.ts`). The test loads `/search` with `goto`, a new document. Sam's old socket closes, and the new page's socket opens a little later. The test asked for the list as soon as the search region showed, so on a slow runner Sam was briefly `away`, not `here`.
- **tv-lyrics-defaults.** The 40 lines roll about once a second. The test checked that 4 lines are shown, then read the roles once. Taken mid-move, the leaving line is still a second `prev` and the new `far` line has not come in yet.

On CI's fixture build both tests passed 20 of 20 (10 runs each, 2 workers) on `277ccd97c` and on `7b4fc2c70`. Neither failed locally, so the cause comes from the failure output and the code above.

## Fix

- history-walk polls `/api/people` until Sam is `here`, then removes Sam. The test still checks the removal reaches the `/search` document. The earlier `/api/people` read in the same file follows a link within one document, so its socket stays up, and it is unchanged.
- tv-lyrics-defaults polls the roles until they settle on `prev, cur, next, far`.

Both pass 20 of 20 on the fix, on `277ccd97c`'s fixture build.

## What would have caught it

- A read of server state just after a full page load can wait for the page's socket, not only for what the page draws.
- A one-shot read of a screen that moves on a clock is a race. Poll it, as `toHaveCount` already does.
