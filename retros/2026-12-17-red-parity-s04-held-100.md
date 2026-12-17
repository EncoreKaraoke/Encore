# Red parity on main: S-04-AT-04 @p320 waits on fonts forever at 100 % text (Dec 17)

Blameless. A fix for a harness hang covered the size it was seen at, but not the other sizes the same cause reaches. No product bug.

## What was red

CI on main at `b415ea0e0`: `core-parity (3/3)` failed on `S-04-AT-04 @p320` at the 4-minute test timeout, on the first try and on the retry, in `page.screenshot` "waiting for fonts to load". Every other pair passed (#5838).

## Cause

- S-04-AT-04 is `?state=loading`, a load the pair holds open on purpose. A document that never finishes loading may never settle `document.fonts.ready`, and Playwright's screenshot waits on it with no bound.
- #5796 fixed this for #5787, where it was seen at 130 % text. It turned on the bounded face wait, and `shotOf`'s font-wait skip, only for `big` shots (`stuck = big && heldLoad(...)`).
- The pair's 100 % shot kept the unbounded wait. It usually settles, so it passed for days. On `b415ea0e0` it didn't, twice.

## Fix

`stuck` is now `heldLoad(pair.app)` at every text size. The face wait moved out of `bigText` into `fontsIn`, and a held load's 100 % shot runs it too, so every held-load shot waits on its faces with a bound and then skips Playwright's font wait.

## What would have caught it

- When a fix is scoped by a cause ("the document never finishes loading"), its guard should key on that cause, not on the case it was first seen in (130 %).
- A hang that only some runs hit needs a reproduction loop (`--repeat-each`) over every size the cause reaches, not only the one in the report.
