# Red Probes on main: name-words reads the Now bar's clamped title as a split (Dec 17)

Blameless. Two PRs each passed alone; together the probe from one misread the other's cut. No product bug.

## What was red

Probes on main at `b1277ca2d`: `probe/name-words.spec.ts` failed 5 of 8 screens at 200 % (C-14 add songs, C-13 crate, G-20 packed line, G-16 playlist, G-28 duet invite), each listing "Brightside" (and on some, "Anything") as split. It reproduced locally on main's fixture build: 5 failed, 3 passed, the same words.

## Cause

- #5811 keeps the Now bar on one row at 200 %: under `@container nowrow (width < 12em)` its title `.l1` is line-clamped to 1 line, so "Mr Brightside" shows as "Mr…".
- #5812 added the name-words probe. It finds a split by asking a word's range for its client rects and counting distinct line tops.
- A line-clamp box still lays out the lines it hides. "Brightside" wraps onto the clamped, hidden lines, and `getClientRects` returns those rects too, so the probe saw the word on two lines while the screen showed one cut with "…".

Each PR's checks ran against main without the other. #5811 merged first; #5812's probe ran green on a base without the clamp and merged after.

## Fix

The probe counts only drawn glyphs: a word's rect counts if it lies inside every box above it that cuts its overflow (`hidden` or `clip`, per axis). A line-clamp or ellipsis cut is allowed; a mid-word wrap on lines that are drawn still fails. Scrollers (`auto`, `scroll`) don't count as cuts, so rows below the fold are still measured.

Checked: on main's build all 8 screens pass, 16 of 16 with `--repeat-each=2`. On the build before #5812's fixes, all 8 still fail on the split names.

## What would have caught it

- A probe that measures glyph boxes measures what is drawn: rects hidden by a clipping or clamping box are layout, not pixels.
- A new probe over many screens is worth one run on the queue's head (main plus the PRs ahead of it) before merge, since any of those PRs can change what it sees.
