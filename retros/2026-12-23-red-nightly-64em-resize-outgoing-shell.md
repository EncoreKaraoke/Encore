# Red nightly on main: specs acted on the outgoing shell after a 64em resize (Dec 23)

Blameless. #6066 made crossing 64em swap PhoneShell and WideShell. The specs that resize across that line mid-page were written when a resize didn't remount the page. A second red in the same run, 02-discover's offline test, is an older race and not #6066's (#6088).

## What was red

Nightly 51267031672 on `3690e67`:

- `probe/crates-all.spec.ts:123`: `boundingBox()` was null at line 139, after a 768 -> 1280 resize.
- `flow/02-discover.spec.ts:252`: the toast "Saved on this phone" never showed.

`probe/you-account.spec.ts:35` failed the same way on #6079's probes. After a 1280 -> 390 resize the toast was missing, and on the retry the click said "Element is not visible".

## Cause

The shell swap runs from a media-query listener, a frame or so after `setViewportSize` resolves.

- `crates-all` took `.all()` handles in that gap, and they were detached by the time it read their boxes.
- `you-account` clicked the outgoing shell's row as it was replaced.

On main, reading `[data-shell]` right after a resize gave the old shell in 8 of 40 resizes. Idle hosts rarely lose the race; the nightly runner does.

It is not a product bug. A toast that is up while the window crosses 64em stays the same node, because the toaster sits outside both shells.

02-discover went offline 330 ms after `goto('/')`, before the socket's first snapshot. The CI screenshot shows the Now bar still waiting for the room. With no room the phone can't keep an Add, so it toasts "Reconnecting... try again in a moment", which is true. Holding the snapshot locally gives the same screen.

## Fix

- The world fixture wraps `setViewportSize` on every page it or a spec opens. The wrapper resolves once the shell the new width asks for is the only one drawn; pages with no phone shell wait for nothing. With the fix, 0 of 40 reads saw the old shell.
- 02-discover waits for the room before it drops the connection.

## What would have caught it

- A PR that turns a CSS-only breakpoint into a remount should grep the specs that resize across it and give them a wait.
- A spec that goes offline to test what the phone keeps should first wait for the room it keeps it for.
