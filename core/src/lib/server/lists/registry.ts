// Every outside-list provider, found by file (#6103): a module in the lists service's `src/providers/` that exports
// `provider` is one, with no edit here. `import.meta.glob` is Vite's, so it runs only when the service is first built for real: bun's tests
// build it with their own modules through `providersFrom`. See docs/SERVER.md#outside-lists.
import { fixturesOn } from '../loopback';
import { providersFrom } from '../../../../../lists/src/registry';
import type { ListProvider } from '../../../../../lists/src/types';

// The probes' provider (D-32): a build without ENCORE_FIXTURES=1 drops the import, and it needs the env at run time too.
declare const __ENCORE_FIXTURES__: boolean | undefined;
const fixture =
	typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__
		? await import('../dev/fixture-list-provider')
		: null;

export { providersFrom };

let found: ListProvider[] | undefined;

/** Every module in `providers/`, read on first use: a bun test that never asks for them never runs Vite's glob. */
export function allProviders(): ListProvider[] {
	return (found ??= providersFrom({
		...import.meta.glob<{ provider?: ListProvider }>('../../../../../lists/src/providers/*.ts', { eager: true }),
		...(fixture && fixturesOn() ? { fixture: { provider: fixture.provider } } : {})
	}));
}
