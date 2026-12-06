// The one lazy toaster chunk, loaded by URL (`virtual:enc-toaster-url`): sonner's own Toaster, for the new screens'
// EncToaster. Sonner's code is in it, so a `?retry=N` re-fetches it; a chunk two entries shared stayed failed for the
// page's life after one failed fetch (#2305).
export { Toaster as SonnerToaster } from 'svelte-sonner';
