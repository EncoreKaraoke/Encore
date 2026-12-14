# Red Probes on main: playlist-delete, offline tap toasts nothing (Dec 14)

Blameless. A product bug: a probe found it, and the probe isn't wrong.

## What was red

`probe/playlist-delete.spec.ts:117` failed on main's Probes:

- at `23358999d`;
- again on the rerun of `70c769b57`'s probe 5/7.

It checks that, offline, a tap on Delete playlist toasts "Reconnecting… try again in a moment". In the CI trace:

- the click lands 12 ms after the button turns `aria-disabled`;
- the reason chunk never loads;
- the toast region stays empty for 15 s.

Locally on 2 CPUs it passed 10 of 10.

## Cause

A control dimmed by the connection loads `disclosure/reason` with a dynamic `import()` on the tap. That covers C8's Button, `tapOfflineSoon` and SettingsRow. The lazy load keeps the toaster out of the imports of every control that only might toast.

On a first visit, the service worker may not yet hold that chunk when the phone goes offline. The tap's import then fails with `Failed to fetch dynamically imported module`. No toast is ever asked for, so EncToaster's bare fallback for an offline first visit has nothing to draw. A failed module import stays failed for its URL, so every later tap on that page fails the same way.

Locally the service worker was already in control and served the chunk offline. On CI's busier runners it wasn't yet.

Logging failed requests on the same test locally showed the reason chunk failing with `net::ERR_INTERNET_DISCONNECTED`, then the import error, and the toast regions stayed empty.

## Fix

EncToaster imports the reason chunk as it mounts, while the page is online. A tap's import then resolves from the module map.

It runs at mount rather than with the toaster's 1 s prefetch, because a tap can come sooner than that. The chunk is small, and its only dependency, the enc toast module, is already in EncToaster's graph.

A new probe in `toast-lazy.spec.ts` covers this case: a first visit with the service worker blocked, then offline, then a tap on Delete playlist.

- On the unfixed build it fails 3 of 3.
- With the fix it passes 5 of 5.
- `toast-lazy.spec.ts` passes 9 of 9 and `playlist-delete.spec.ts` passes 15 of 15.

## What would have caught it

- The first-visit offline probes covered the toaster's chunk but not the chunks that ask for a toast. Any lazy import on an offline path needs its own first-visit, service-worker-blocked case.
- A probe that goes offline right after load depends on the service worker's timing unless it pins that timing. To test the offline path itself, block the worker.
