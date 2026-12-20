# Red nightly on main: the line's second round, two matrix marks, a drawer measure (Dec 19)

Blameless. Each PR passed its own checks; the specs and runs that broke only run in the nightly. One product change was intended; nothing in the product was wrong.

## What was red

The nightly on `8285f04ef` (green on Dec 18) failed four checks: suite-1 (27 flow tests), parity matrix 1/3 and 3/3 (3 runs) and tv (1 test). Issues #5881, #5882 and #5883.

## Cause

- **26 flow tests (#5855).** The line's Everyone view now shows every queued round with a marker (DL-OWN-27). The LINE-EDIT room gives Sam a second song for the next round, so Everyone gained a fifth row: `openLine`'s count of 4 failed, `rowOf(…, 'You')` matched two rows, and the screen reader's "Nth of 4" became "of 5".
- **1 flow test (#5853).** H-05-AT-18 read the Playback row's box and the Instrumental strip's box in two `boundingBox()` calls while the drawer sheet was still settling, so the second read came from a different sheet height. Settled, the strip is 9.6 px below the row; there is no overlap.
- **3 matrix runs (#5850, #5855).** Two marks covered more sizes than differ: G-35's panel mark covered 1280 and 1440, and C-24 Room sheet's covered 1440. Those runs pass, which a `test.fail` mark reports as a failure.
- **1 tv test.** T-04-AT-13 took 1582.6 ms against 1500 ms once. Not traced to a merge; left as is and watched on the next nightly.

The flow specs and the parity matrix run only at night, so none of the three PRs met these tests before merging.

## Fix

- The LINE-EDIT helpers read this round's rows (`li:not([data-rmk] ~ li)`), `openLine` also checks the one round marker, and the four screen-reader lines count the whole line (5).
- H-05-AT-18 measures both boxes in one frame and polls until the sheet settles.
- G-35's panel mark is `@w1024` only; C-24 Room sheet loses `w1440`; both newly passing runs are listed in `MATRIX_UNMARKED`.

Checked on main's fixture build: the LINE-EDIT, s05-undo and skip-break specs pass, 32 of 32, and the matrix-mark guard passes.

## What would have caught it

- Running the flow specs a PR reaches on the PR itself. #5765 (approved Dec 20) does that with `--only-changed`.
- A PR that adds a size-wide parity mark can name the sizes it saw fail rather than all of them.
- Read two boxes in one frame when a test compares them inside something that moves.
