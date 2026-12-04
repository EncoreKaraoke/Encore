// svelte-sonner's `toast`, except that every toast shown asks each mounted toaster to load (toast-wake.ts), so no
// page ships the toaster until a toast needs it (#1309), and a load that failed is tried again on the next toast.
// Sonner holds a toast pushed before a Toaster mounts and shows it on mount. Import `toast` from here, never from
// 'svelte-sonner' (`toast-lazy.test.ts`).
import { toast as sonner } from 'svelte-sonner';
import { need } from './toast-wake';

export { whenToastNeeded } from './toast-wake';

// `dismiss` shows nothing, so it never pulls the toaster in.
export const toast: typeof sonner = new Proxy(sonner, {
	apply: (target, self, args) => (need(), Reflect.apply(target, self, args)),
	get: (target, key, receiver) => {
		const value = Reflect.get(target, key, receiver);
		if (typeof value !== 'function' || key === 'dismiss') return value;
		return (...args: unknown[]) => (need(), Reflect.apply(value, target, args));
	}
});
