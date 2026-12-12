# Red Probes on main: deck-room, now-card-idle-play and browse-see-all (Dec 12)

Blameless. All three reds came from product changes that were right, and from probes that weren't updated alongside them.

## What was red

Probes on main, reproduced on `f2238c18e`. Every one is a hard fail, not a flake.

1. `probe/deck-room.spec.ts` G-23-AT-08, from `318a69fb9` (#5498) on: after Space picks Full, one Tab was expected to reach I'm ready.
2. `probe/now-card-idle-play.spec.ts`, "a reboot that lost the song on stage": after the reboot it waited for no `.wav` stem anywhere in the library.
3. `probe/browse-see-all.spec.ts`, two G-07 tests: each looked for a button named "Back to Discover". This one first showed on the Probes run dispatched on the fix branch, because every later push run on main had been cancelled.

## Causes

1. **#5498 (#5489) put the guide's ⋯ ("More guide levels") right after Off / Low / Full**, as the owner ruled. It is a real Tab stop, which keyboard users need to reach the fine level, so Tab from Full now lands on ⋯ before I'm ready. #5496 only changed the card's layout at 320 / 130 % and is not involved.
2. **#5512 (#5509) converts legacy stems one song at a time and skips the song on stage**, whose TV may be streaming the WAV. After the reboot, #5378's reconcile starts Theo's "long" while the pass is still on "sweet-caroline", so "long" is on stage when its turn comes and keeps its WAV until the next boot. A run showed exactly that: caroline was on `.flac`, "long" was on `.wav` and on stage. The product is safe, since it plays the kept WAV. The probe's "no `.wav` anywhere" can never hold when the stage song comes second.
3. **#5392 (#4990) names See all's and Search's Back "Back" when it goes back within the app**, and "Back to Discover" only when it goes to Discover. Both G-07 tests reach See all after earlier pages in the same tab, so the button is "Back". `SEL.searchBack` had the same stale label. `returnHomeFromBrowse` falls back to a URL load when its tap misses, so that one hid the rename instead of failing.

## Why it reached main

- **Probes run only on pushes to main** (and on a manual dispatch), not on pull requests. A PR's checks cover unit, component, parity and TV, so a stale probe passes every check a PR gets.
- #5392's takeover ran its component and parity specs locally, not the probes for the screens it renamed.
- While the merge queue was busy, each push run on main was cancelled by the next one. So the first finished Probes run after each of these merges came hours later, or not at all.

## Fix

All three probes now follow the product; there is no product change.

- G-23-AT-08 tabs Full, then ⋯, then I'm ready.
- The reboot test waits until the only stem still on `.wav` is the song on stage.
- G-07 finds "Back" exactly, and `SEL.searchBack` matches both of the labels G-06 can give.

Each spec passes with `--repeat-each=3`, and the Probes run dispatched on the branch is green.

## What would have caught it

- A PR that changes a control's name, adds a Tab stop or changes a boot pass greps the probes for that name, screen or pass and runs them, or dispatches Probes on its branch, before asking for review.
- A health check reads main's last _finished_ Probes run, not only the newest one, since push runs on main cancel each other while the queue is busy.
- A test helper that falls back silently (like `returnHomeFromBrowse`) can hide a broken selector; the selector it falls back from deserves its own assertion somewhere.
