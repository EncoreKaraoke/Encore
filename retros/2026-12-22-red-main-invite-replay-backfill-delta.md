# Red main: a boot backfill delta moved the rev a unit test's hello named (Dec 22)

Blameless. No merge caused it. The test's own app queued background jobs whose first dispatch can land mid-test on a slow runner.

## What was red

CI's `core` job on `bf8908e93` (#6030, a probe-spec change) failed one unit test: `tests/unit/server/ws/invite-replay.test.ts`, "#5205: the revs a phone missed come back in one frame, and a phone that missed none is told so". It timed out waiting for the empty delta. CI was green on `80bef082f`, and the full unit suite on `bf8908e93` passed locally (6822 pass, 0 fail).

## Cause

The test takes the rev from a replay, opens a new socket, and says `hello` at that rev. It expects the "nothing missed" answer, an empty delta at that rev. That answer only comes when no rev has been logged in between.

The file builds its own app, and that app's boot passes include the lyrics backfill. On the fixture library, the backfill queued about 40 `align` jobs. No worker is connected, so each job's first dispatch publishes a `media:status` to the room, and that moves the rev. Locally those dispatches finish before the test starts. On the CI runner they were still landing during it. After one landed, the hello was answered with a replay rather than the empty delta, and the poll timed out.

Publishing one `media:status` between the replay and the hello reproduces the exact error every time. The test passed 20 of 20 alone, and 24 copies run at once, without it.

## Fix

The file turns the backfill off (`ENCORE_LYRICS_BACKFILL=0`, put back after the file), so its app queues no jobs. It also awaits `bootPassesDone` before the tests, since the boot passes end in a `queue:sync` that would move the rev too (#5679, #5715, #5716). With the fix, the app has 0 queued jobs, and the file passes 20 of 20.

## What would have caught it

A test that names an exact rev, or counts deltas, has to start from a quiet room. Await `bootPassesDone`, and turn off boot passes that queue jobs.
