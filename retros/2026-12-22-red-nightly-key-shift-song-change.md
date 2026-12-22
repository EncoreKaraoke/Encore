# Red nightly on main: the key-shift probe read the old song's counter (Dec 22)

Blameless. No merge caused it. The nightly on `ae4d08ee9` failed it once, and an earlier nightly on the same sha passed. The race has been in the probe since it was written.

## What was red

Nightly 51020702439 on `ae4d08ee9` failed `probe/p3-key-shift.spec.ts:413`, "a song change resets the shift and the fresh song still decodes" (#6021):

```
audio must keep decoding on the fresh song after a shifted one: decoded 819200 → 200704
```

The decoded byte counter went down between the two reads 1.8 s apart. A counter that only counts up can't fall on one element, so the two reads came from two elements.

## Cause

After the skip, the probe waits for the server: the next song is current and `keyShift` is back to 0. Then it reads the TV's master element twice. The TV swaps its master to the next song's instrumental only after the server's broadcast reaches it. On a slow runner, the first read could land on the old song's element, which had decoded the whole shifted song (819200). The second read landed on the fresh one (200704).

`p4-transport.spec.ts` T1e already waits for the master's `src` to change after a skip. This probe didn't.

On CI's fixture build of `896ab9f04` the probe passed 10 of 10 as on main (workers 2, no retries), so the window is narrow.

## Fix

Before the skip, the probe keeps the master's `src`. After the server moves on, it waits for the TV's master to carry a different `src`, as T1e does, and only then takes the two counter reads. With the fix it passed 10 of 10 on the same build.

## What would have caught it

- Waiting on the screen under test, not only the server, before reading it. A server write reaches the TV a broadcast later.
- A counter that falls is a sign of two elements, and the message could say so. That would have pointed here at once.
