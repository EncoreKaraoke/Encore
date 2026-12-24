# Red main: flow 13's playlist add expects no playlistId (Dec 24)

Blameless. #6133 changed what a command sends, and no flow run on the way to main ran the spec that checks it.

## What was red

`flow/13-playlists.spec.ts:121`, "flow 13: a playlist → Add one song, Add all, …", failed at line 147 on main `0a306b7`. The `line.add` op carried a `playlistId` that the spec's exact `toEqual` didn't expect. It showed up first on the next-gen branches after a sync. Locally, on main with CI's fixture build, the spec gave 1 failed, 2 passed and 1 skipped.

## Cause

#6133 (ENC-NGBE-007) sorts a playlist first once you add from it. `PlaylistPage.svelte` now calls `add(song, id)`, so `line.add` names the playlist. That's the intended behaviour, and the spec was written before it.

## Fix

#6176's PR has the spec's `playlist()` helper return the playlist's id, and line 147 expects `playlistId` on the op. After the fix, the spec on main's build gives 3 passed and 1 skipped (the same skip).

## What would have caught it

Main had no flow signal between #6133 and the next nightly (#6175):

- **The PR's run:** flow-select on #6133 said "no flow spec reaches this change", so core-flow was skipped. The spec reaches the changed files through a route (`/playlists/[id]`) rather than an import, which is likely why the walk missed them.
- **The merge group:** merge-group runs never run core-flow.
- **The nightly:** the last nightly before the break ran on `9666d0a`, before #6133.

Either a flow-select that follows routes or a merge group that runs the specs flow-select picks would have caught this before it merged.
