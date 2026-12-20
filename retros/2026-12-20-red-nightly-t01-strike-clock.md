# Red nightly on main: T-01-AT-06 timed a 4 s strike from 1 ms too late (Dec 20)

Blameless. The test's clock started after the thing it timed; the TV kept the strike up for its full 4 s.

## What was red

The nightly on `c7b05298c` (run 50677668290) failed `playwright · tv` on one test: `T-01.spec.ts:214`, T-01-AT-06. `expect(Date.now() - heard).toBeGreaterThanOrEqual(4_000)` received 3999. It was the first time this test had failed on a nightly.

## Cause

`heard` is what `tv.load` returns: the time this side heard the fixture frame on the TV's socket. The page gets the same frame and sets its 4 s timer (`EXPIRED_MS`) at about the same moment, and sometimes a little before Playwright reports the frame. Counting 4 s from `heard` therefore starts the stopwatch after the timer, and a 1 ms gap is enough to fail.

Timing it inside the page does not fix it either. The timer is set in an effect, and `data-state` flips in a later flush. An in-page observer saw the strike begin 2.4 ms after the timer was set, so the gap measured 3997.6 ms on all 20 runs.

## Fix

The test takes its own time before `tv.load` sends the state, which is before the page can set its timer, and checks `Date.now() - sent >= 4_000` once the new code shows. That bound holds on every run with no tolerance. T-01-AT-06 passed 20 of 20, and the whole T-01 spec 160 of 160, on main's fixture build.

The TV specs have no other lower bound on a time taken after its trigger. T-16 starts its clock before going offline. T-15-redial, the t04-audio checks and T-01-AT-05 have 100-500 ms of margin, or measure on one clock.

## What would have caught it

- Start a duration's clock before its trigger, not when an event reports that the trigger landed.
- A `>=` on a timer's own length has no slack. Any start taken after the timer's start can fail it.
