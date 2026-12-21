# Red nightly on main: G-07 #4913's hold held only when the service worker was late (Dec 21)

Blameless. The browse page kept its chips, rows and focus through the reload. The test held its request only on some runs.

## What was red

The nightly on `1bcba87` (run 50877213851) failed `playwright · suite-1` on one test, `see-all.spec.ts:39` (G-07 #4913). The failure was `toHaveURL(/[?&]f=ready$/)` at line 53, timing out after 15 s on `/browse/room?at=theo`. The spec failed 1 of 10 runs on main `4ce2cc3` and 1 of 10 on `38bda49`, the last green nightly, so no merge since then caused it.

## Cause

The spec held every `__data.json` request with `page.route`, pressed Space on Ready now, and then expected the URL to change while the request was held. SvelteKit's `goto` moves the URL only once the new page's data has arrived, so that order can never pass while the hold holds.

It usually passed because the hold usually didn't hold. Once the app's service worker controls the page, the worker makes the data request itself, and `page.route` never sees it. The traces show this:

- In a passing run, `f=ready`'s request answered 200 while the test thought it was held.
- In the failing run, the worker was not in control yet. The request was held, and the URL could not move until the release, which came after the check.

`page.context().route` does not catch the worker's request either: the hook never fired on 18 of 20 runs.

## Fix

The test now takes the service worker out first: it unregisters it, stops the page from registering it again, and reloads. Then it holds only Ready now's data request, and waits until that request was asked for. While it is held, the test checks that the chips and rows are still drawn and that Ready now still has focus. After the release it checks the URL and focus.

- The new spec passed 20 of 20.
- With the URL check moved back before the release, it failed 3 of 3. So the hold now holds on every run.

No other Playwright spec holds `__data.json`.

## What would have caught it

- When a spec holds a request with `page.route`, check that the hook fired. A hold that never runs passes silently.
- Anything the page fetches through the service worker is out of `page.route`'s reach. Block or remove the worker before you hold or fake its requests.
