# Red main: the default background upgrade queued on boxes that can't run it (Dec 23)

Blameless. #6071 turned an opt-in path on by default. The probes are the first suite that runs that path with a worker lacking the upgrade's capability.

## What was red

The Probes workflow on `27ceb0839` (#6071) failed 17 tests across probe shards 1/7 to 4/7. The commit before it, `32e9a7d21`, passed every shard. The failing specs: a11-library, a12-seed, a12-song-fix, a24-log, evicted-song-remade, offline-lyrics, p23-progress-never-backwards and p32-lyrics-fix. a24-log and a11-library fail the same way on this host.

## Cause

#6071 set `autoUpgrade: true` with Mel-Band Kim as the upgrade, which needs `stems:melband`. A stems completion queued the `stems-upgrade` whatever the fleet could run. The probes' fake worker advertises `stems` and `align` only, so every made song kept a queued upgrade that no worker would ever take. That had three effects:

- **The song log** counted the queued upgrade as a live job. It drew a fresh "Run 2 · Being made" on a ready song (a24-log).
- **The admin Library** re-reads its list only when the set of queued songs changes. The song never left that set, so its row kept the stale On hold (a11-library).
- **Specs that wait for the queue to drain** never finished (p23, a12-seed, offline-lyrics and others).

The same happens on any real box whose workers lack the zoo, so this was a product bug and not only a test clash. Before #6071 the upgrade was off by default, so the gap never showed.

## Fix

- **Upgrade queueing:** a stems completion queues the upgrade only when the hub's `held` says a connected worker can take it.
- **Library:** the live flip leaves Better stems out, so a ready song's row is re-read when its last real step ends.
- **Song log:** a run made only of Better stems is named "Better stems", not "Being made".
- **Tests:**
  - a unit test pins "no capable worker, no upgrade";
  - a new a24-log probe makes a song on a worker that can upgrade, holds the upgrade open, and checks both screens. It fails on `27ceb0839` and passes on the fix.

## What would have caught it

Flipping a default on runs that path everywhere the old default never did. Run the probe shards on a PR that changes a profile default, even when it touches no UI file. The `probes` path filter skipped #6071 because it changed only server and contract files.
