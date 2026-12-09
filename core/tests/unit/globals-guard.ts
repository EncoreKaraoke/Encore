import { afterAll } from 'bun:test';

// Every test file runs in one process, so a browser global one file sets and keeps leaks into every file bun
// runs after it, in an order that differs by checkout (#1321). The run fails if any file left one changed.
const g = globalThis as Record<string, unknown>;
const KEYS = ['window', 'document', 'navigator'] as const;
const start = KEYS.map((k) => g[k]);

// `process.env.X = saved` with `saved` undefined stores the string "undefined", which a path read resolves to
// ./undefined: MEDIA_DIR left so made core/undefined/ with the media layout in it. Restore an unset var with delete.
const stringifiedAt = () => Object.keys(process.env).filter((k) => process.env[k] === 'undefined');
const stringifiedAtStart = new Set(stringifiedAt());

afterAll(() => {
	const left = KEYS.filter((k, i) => g[k] !== start[i]);
	if (left.length) throw new Error(`a test file left globalThis.${left.join(', ')} changed: restore it in afterAll`);
	const stringified = stringifiedAt().filter((k) => !stringifiedAtStart.has(k));
	if (stringified.length)
		throw new Error(
			`a test file set process.env.${stringified.join(', ')} to the string "undefined": restore an unset var with delete`
		);
});
