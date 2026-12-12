# Red Probes on main: deck-room G-23-AT-08 and now-card-idle-play's reboot test (Dec 12)

Blameless. Both reds came from product changes that were right, and from probes that weren't updated alongside them.

## What was red

Probes on main from `318a69fb9` (#5498) on, reproduced on `f2238c18e`. Both tests are a hard fail, not flakes.

1. `probe/deck-room.spec.ts` G-23-AT-08: after Space picks Full, one Tab was expected to reach I'm ready.
2. `probe/now-card-idle-play.spec.ts`, "a reboot that lost the song on stage": after the reboot it waited for no `.wav` stem anywhere in the library.

## Causes

1. **#5498 (#5489) put the guide's ⋯ ("More guide levels") right after Off / Low / Full**, as the owner ruled. It is a real Tab stop, which keyboard users need to reach the fine level, so Tab from Full now lands on ⋯ before I'm ready. #5496 only changed the card's layout at 320 / 130 % and is not involved. The product is right; the probe kept the old focus order.
2. **#5512 (#5509) converts legacy stems one song at a time and skips the song on stage**, whose TV may be streaming the WAV. After the reboot, #5378's reconcile starts Theo's "long" while the pass is still on "sweet-caroline", so "long" is on stage when its turn comes and keeps its WAV until the next boot. A run showed exactly that: caroline was on `.flac`, "long" was on `.wav` and on stage. The product is safe, since it plays the kept WAV. The probe's "no `.wav` anywhere" can never hold when the stage song comes second.

## Why it reached main

- #5498's own run checked the component and parity specs. G-23-AT-08 is a probe, and the probe shard had no run on its head before it merged.
- #5512 merged while the main push runs were being cancelled by the next merge, so its first finished Probes run came later.

## Fix

Both probes now follow the product:

- G-23-AT-08 tabs Full, then ⋯, then I'm ready.
- The reboot test waits until the only stem still on `.wav` is the song on stage.

No product change. Both specs pass with `--repeat-each=3`.

## What would have caught it

- A PR that adds a Tab stop or changes a boot pass greps the probes for the same screen or pass (`deck-room`, `now-card-idle-play`, `Tab`, `recompress`) and runs them before it opens.
- A health check reads main's last _finished_ Probes run, not only the newest one, since push runs on main cancel each other while the queue is busy.
