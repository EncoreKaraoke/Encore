// The new screens' own toaster chunk (#2305): EncToaster loads it by URL, so it never pulls in the old sonner wrapper
// and phase 9 can delete that wrapper.
export { Toaster } from 'svelte-sonner';
