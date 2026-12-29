// Every outside-list provider, found by file (#6103): a module in the lists service's `src/providers/` that exports
// `provider` is one, with no edit here. `import.meta.glob` is Vite's, so it runs only when the service is first built for real: bun's tests
// build it with their own modules through `providersFrom`. See docs/SERVER.md#outside-lists.
import { fixturesOn } from '../loopback';
import type { ListProvider } from '../../../../../lists/src/types';

// The probes' provider (D-32): a build without ENCORE_FIXTURES=1 drops the import, and it needs the env at run time too.
declare const __ENCORE_FIXTURES__: boolean | undefined;
const fixture =
	typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__
		? await import('../dev/fixture-list-provider')
		: null;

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

let found: ListProvider[] | undefined;

/** Every module in `providers/`, read on first use: a bun test that never asks for them never runs Vite's glob. */
export function allProviders(): ListProvider[] {
	return (found ??= providersFrom({
		...import.meta.glob<{ provider?: ListProvider }>('../../../../../lists/src/providers/*.ts', { eager: true }),
		...(fixture && fixturesOn() ? { fixture: { provider: fixture.provider } } : {})
	}));
}
