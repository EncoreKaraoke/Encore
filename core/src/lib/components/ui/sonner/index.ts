// The one lazy toaster chunk, loaded by URL (`virtual:toaster-url`, `virtual:enc-toaster-url`): the old phone's
// wrapper and the new screens' sonner Toaster. One chunk, so sonner's code is in it and a `?retry=N` re-fetches it;
// two chunks shared it, and a failed shared fetch stayed failed for the page's life (#2305). Phase 9 deletes the wrapper.
export { default as Toaster } from './sonner.svelte';
export { Toaster as SonnerToaster } from 'svelte-sonner';
