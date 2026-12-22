# Red nightly on main: the TV lyrics probe read its line roles once (Dec 22)

Blameless. No merge since the last green nightly caused it. The one-shot read has been in the probe since it was ported to the new TV (#3182). It failed once, on the nightly runner.

## What was red

The nightly on `277ccd97c` (green on `7b4fc2c70`) failed `probe/tv-lyrics-defaults.spec.ts:23` (#2714) at its last check. It expected the T-04 rows' roles to be `prev, cur, next, far` and read `prev, prev, cur, next` (#6021).

#6002 (TV role tokens) was the suspect, since it landed in that range and touches the lyric stage. Its changes there are values only: two line heights swapped for tokens of the same value, and the glide's easing string read from `tokens.ts`. Nothing in it changes which rows show or their order.

## Cause

The probe waits for the count of shown rows with `toHaveCount(4)`, which retries. It then read the roles once with `evaluateAll`. The song keeps moving through its 40 lines while the probe runs, and `shownLines` never gives two `prev` rows. So the bad read caught the stack between two lines: the old previous line not yet gone, and the new far line not yet in.

On CI's fixture build the probe passed 10 of 10 on `277ccd97c` and 10 of 10 on `7b4fc2c70` (workers 2, no retries). It never reproduced, so it is a timing flake in the probe, not a change in the stage.

## Fix

The roles check is polled, as the count above it already is (`expect.poll`). A wrong order that lasts still fails it; a read that lands mid-change waits for the next one. With the fix the probe passed 20 of 20 on `277ccd97c`'s fixture build.

## What would have caught it

- Every check on a screen that keeps moving retries. A one-shot `evaluateAll` after a retrying check reads a later moment than the one that passed.
- Open question: whether the in-between stack is ever painted. It was never seen in 40 local runs. If a parity or motion shot catches two previous lines, that is a stage bug to file on its own.
