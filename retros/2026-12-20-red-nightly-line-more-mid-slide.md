# Red nightly on main: the line's ⋯ tapped while the drawer was still sliding (Dec 20)

Blameless. No merge since the last green nightly caused it: the race has been in the probe since #2780 added it (Dec 4), and the nightly runner hit it once.

## What was red

The [nightly on `36e5e4cf9`](https://github.com/EncoreKaraoke/Encore/actions/runs/50659139487) (green on `1b66ebb1c` for this test) failed probe `line.spec.ts:134`, "G-21 §6, G-20 §6": it waited 240 s for the `Remove` menu item and timed out.

## Cause

The test opens Mine's ⋯ › Save to playlist, goes Back to `/line`, then taps the first row's ⋯ again. Back slides the drawer up again. The trace shows the tap reported as done while the drawer's top was still moving from about y=160 to y=75 over the next 300 ms. Playwright's own "stable" check passed between two frames of the slide, the tap landed off the ⋯, no menu opened, and the wait for `Remove` ran out.

The app behaves as designed: a tap on a moving control can miss on a phone too. On main's fixture build the test passed 10 of 10 locally.

## Fix

Spec only. A helper, `openMore`, waits until the drawer's box stops changing between two reads 100 ms apart, taps the row's ⋯, and checks `aria-expanded="true"` before the test reaches for a menu item. Every ⋯ in `line.spec.ts` goes through it, since the drawer also slides in on the first open. The changed tests passed 20 of 20 each (`:134`, the Save to playlist Back test, the offline Remove test) on the fixture build.

## What would have caught it

- After a navigation that moves a sheet (open, Back), wait for it to stop moving before tapping inside it, and check the tap did what it should (menu open) before waiting on what comes next.
