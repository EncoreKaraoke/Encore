// A stand-in for `$lib/client/shell/history.svelte` with every export a no-op, read off the module's own source. Bun's
// `mock.module` is process-wide, so a stub naming only the exports one test needs breaks every later file that imports
// another one.
import { readFileSync } from 'node:fs';
import { at } from '$test';

const src = readFileSync(at('src/lib/client/shell/history.svelte.ts'), 'utf8');
const names = [...src.matchAll(/^export (?:async )?(?:function|const|let) (\w+)/gm)].map((m) => m[1]!);

export function historyStub(over: Record<string, unknown> = {}): Record<string, unknown> {
	return { ...Object.fromEntries(names.map((n) => [n, () => {}])), ...over };
}
