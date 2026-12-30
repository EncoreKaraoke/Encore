// Every outside-list provider is a module that exports `provider` (#6103): a new one is one file in `providers/` and
// nothing else. Core finds them with Vite's glob, the service's own server with Bun's; both check them here.
import type { ListProvider } from './types';

const ID = /^[a-z][a-z0-9-]{1,23}$/;

/** The providers among `modules`, in id order. A module without a well-formed `provider` is a bug: it throws. */
export function providersFrom(modules: Record<string, { provider?: ListProvider }>): ListProvider[] {
	const seen = new Set<string>();
	return Object.entries(modules)
		.map(([path, m]) => {
			const p = m.provider;
			if (!p || !ID.test(p.info?.id ?? '') || typeof p.browse !== 'function' || typeof p.tracks !== 'function')
				throw new Error(`[lists] ${path} exports no provider`);
			if (seen.has(p.info.id)) throw new Error(`[lists] two providers are ${p.info.id}`);
			seen.add(p.info.id);
			return p;
		})
		.sort((a, b) => a.info.id.localeCompare(b.info.id));
}
