# Red main: core-parity hangs on paused-clock prototypes (#5549)

## What happened

#5544 (test-only) made the parity harness wait two animation frames after it puts in a pair's masks, so a shot never
draws a frame from before them (#5433). From its merge, main's core-parity timed out: C-24 sheet 2, G-06 Online loading
and C-25 No invite at every width, and shard 1/3 hit its job time limit.

## Why

A few prototypes (`PROTO_FIRST_MOMENT`) run on a Playwright clock paused at their first moment. A paused clock never
runs a `requestAnimationFrame` callback, so the wait never ended. These shots were not stale: no test reached its
screenshot. A name shadowed in `hide()` (`own`, the context, then the pair's masks) cost one more local round.

## Why we missed it

#5544's own head (2481449) was red on core-parity shards 1 and 2. core-parity is not a required check, so the queue
took it on core-gate and worker-gate, and the red wasn't read before the enqueue.

## Fix

The wait is skipped on a prototype held at its first moment. Those shots are taken as they were before #5544, and
every other page keeps the wait.

## Follow-up

Before an enqueue, the reviewer reads every check on the head, required or not: a red core-parity on a PR that changes
the parity harness is a must-fix.
