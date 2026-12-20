# Red nightly on main: the surprise sheet's first pick on a slow socket (Dec 20)

Blameless. No merge since the last green nightly caused it: the race has been in the surprise sheet since #2505 built it (Dec 4), and a slow socket on the nightly runner hit it once.

## What was red

The nightly on `1b66ebb1c` (green on `1c5d4f241`) failed parity matrix 1/3 on one run: `app G-11 Wide @w1024`, 8 % of pixels different. The app drew "Not enough songs for a surprise yet." where the pick card should be. `G-11 A pick @w1024` loads the same URL and passed in the same run.

## Cause

On a cold load of `/surprise`, the sheet asked for its first pick as soon as it opened. When the phone's socket was still `connecting`, that took the offline path, which picks from Discover's Ready tonight shelf. With the shelf not loaded yet, the pick was empty, and since the sheet only asks again when it has no pick, it stayed on the empty line after the socket came up.

On main's fixture build the pair passed 20 of 20 locally. With the socket's open and messages held back 1.5 s in the page, it showed the empty line every time. It is a real bug for a guest on a slow network, not only a test flake. #2161 saw the same empty pick when Playwright routed the socket.

The same stuck line had a second way in: a phone whose socket dropped before it first opened (reconnecting or offline) picked offline from that empty shelf, and nothing asked again once it was back online.

## Fix

The sheet's first pick waits until the phone is no longer `connecting`, then asks the server (D-36). Reconnecting and offline keep the offline pick (G-11-AT-10), and an offline "too few" is asked again once the phone is online, so the sheet never sticks on it. `shouldAsk` in `surprise.ts` holds that rule, with a unit test.

Two new probes in `surprise.spec.ts` hold the socket back on a cold load. One checks the server is asked for the pick once connected: it fails 3 of 3 on main and passes 5 of 5 with the fix. The other drops the socket before it opens, sees the offline "too few", and checks the server is asked once the phone is back online: it fails 2 of 2 without the retry and passes 6 of 6 with it. The surprise probes and G-11 at w1024 (10 of 10) pass on the fix's fixture build.

## Result

The fix merged as #5969 (`36e5e4cf9`). The nightly on that sha passed all three parity matrix shards, G-11 Wide @w1024 included. That night stayed red on two other tests, tracked apart from this one: `c11-engine.spec.ts` TV-08 in the component project (also red the night before, #5970), and `line.spec.ts:134` in suite-3.

## What would have caught it

- A probe that loads a screen with a slow socket. The connection's first state is easy to forget when every local run connects at once.
- A screen whose first data depends on being online can wait for `online` rather than treating `connecting` as offline.
