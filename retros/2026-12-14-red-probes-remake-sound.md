# Red Probes on main: remake-sound, queued and playing mid-remake (Dec 14)

Blameless. A race in the probe, not a product bug, and not #5657.

## What was red

Probes on main at `70c769b57` (#5657), probe 5/7: `probe/remake-sound.spec.ts:89`, "queued and playing mid-remake", failed on the first try and on its retry. Both times `/media/<old instrumental>` answered 404 while `/api/library`, read about 15 ms earlier, still named the old file. The job's rerun passed it. In the 100 Probes runs before it, the spec had not failed once. Locally it passed 11 of 11 on main's fixture build, on 2 CPUs and on 32.

## Cause

The loop checked that the old file is there "while the turn lasts" like this:

1. read the song's row;
2. read what the TV has played;
3. `GET` the old file.

`playedMedia` lists every element the TV has played, so a song that has ended still counts as playing the old file. When the turn ends, `settle` swaps the held remake in and writes the row at once (`persistMedia`), and only then queues the old file's delete. If that lands between step 1 and step 3, the row the loop holds is out of date, and the 404 is the correct answer for a file the song no longer names.

The failure screenshot shows "The mic is free" and "Thanks for singing, Ana", so the turn had ended. #5657 only changes the TV's lyric rows; it doesn't touch the remake path, the row or the delete.

## Fix

The loop reads the row after the file. Since the swap names the new file before the old one goes, a 404 under a row that still names the old file is the bug, and the probe still fails on that. A 404 the swap landed between now breaks the loop like any other swap. The spec passes 6 of 6 on 2 CPUs.

## What would have caught it

- A probe that reads two things the server changes together reads them in the order the server writes them: here the file first, then the row that stops naming it.
- `playedMedia` means "has played", not "is playing". A check that means the latter should also look at `ended` or `paused`.
