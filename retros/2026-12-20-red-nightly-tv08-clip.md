# Red nightly on main: TV-08 read a whole lyric row as clipped (Dec 20)

Blameless. The test measured the wrong thing; the TV drew the line correctly.

## What was red

The nightly's `playwright · component` job failed one test on `1b66ebb1c` and again on `36e5e4cf9`: `c11-engine.spec.ts:56`, TV-08. Its check `scrollWidth > clientWidth + 0.5` was true for a row of the 64-letter word. Component had been green on the six nightlies before, up to `1c5d4f241`. The failure screenshot shows both rows whole, 32 letters each, well inside the column.

## Cause

TV-08 used `scrollWidth` to mean "the text runs past the row". A row's `scrollWidth` also counts its scrollable overflow, and each row holds an absolutely positioned wipe that moves on transforms while the line plays. A 1 px reading from that is not a clip.

It could not be made to fail anywhere else. It passed in every one of these runs:

- Locally, on the nightly's whole component list in its order, and 50 times on its own.
- On PR CI, 17 times: in its usual shard, in the nightly's spec order, and 15 repeats.
- On PR CI once more, in a job copied from the nightly's component step: ffmpeg, an `ENCORE_FIXTURES=1` build, `FUZZ_RANDOM`, the JSON reporter, unsharded, `--retries=0`. That gave 304 passed.

Rows measured exactly 448 px, with `scrollWidth == clientWidth`, on both ends of `1c5d4f241..1b66ebb1c`. Nothing in that range touches the lyric engine or rows. So the bisect has no commit to land on, and the two red nights look like a timing edge on the nightly runner that only this check could see.

## Fix

TV-08 now checks the row's own text, by its range's box, against the row's box, with fractional geometry and 0.5 px of slack. If it ever fails, it reports each row's edges plus `scrollWidth` and `clientWidth`. The new check still fails when a row really clips: with the rows squeezed to 300 px in a local run, it failed with the text 148 px past the box. The stage's own fit (`LyricStage`) is unchanged. On the red nights it had not stepped the line down, which matches a row that fit.

## What would have caught it

- Check what the user would see: the text against its box, not an overflow number that includes moving decoration.
- Have a check print its numbers when it fails, so a red that happens only on the nightly can be read from one log.
