// #5577: a read's fixture answer first. Its own module, apart from result.ts, which the fixture door imports: the
// door can't import the module that awaits it.
import type { Read, ReadEvent, ReadKey } from './result';

// Dev fixtures (D-32), as the hook loads them: a build without ENCORE_FIXTURES=1 drops the import. Unit tests run
// without Vite, where the constant is undeclared and so off.
declare const __ENCORE_FIXTURES__: boolean | undefined;
const fixtures =
	typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__
		? await import('$lib/server/dev/fixture-route')
		: null;

/** The served fixture room's answer to `key` when it has one, else `real()`. */
export function fixtureFirst<T>(event: ReadEvent, key: ReadKey, real: () => Read<T>): Read<T> {
	return (fixtures?.fixtureRead(event, key) as Read<T> | null | undefined) ?? real();
}
