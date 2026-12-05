// G-36's Credits list names everything CREDITS.md credits that ships in the app: each Code row, each Data section and
// the reaction artwork. Model weights and benchmark music are not in the app, so they are not on the list.
import { expect, test } from 'bun:test';
import { read } from '$test';
import { t } from '$lib/copy';

const credits = read('..', 'CREDITS.md');
const section = (title: string) => credits.split(/^## /m).find((s) => s.startsWith(title)) ?? '';

test("G-36's Credits list matches what CREDITS.md credits in the app", () => {
	const code = [...section('Code\n').matchAll(/^\| (?:A patch to )?\[([^\]]+)\]/gm)].map((m) => m[1]);
	const rest = [...credits.matchAll(/^## (?:Data|Reaction artwork): (.+)$/gm)].map((m) => m[1]);
	const names = [...code, ...rest];
	expect(names).toEqual([
		'shadcn-svelte',
		'Lucide',
		'svelte-adapter-bun',
		'Moby Hyphenator',
		'common passwords',
		'Noto Emoji'
	]);
	const list: readonly string[] = t.you.help.credits;
	expect(list).toHaveLength(names.length);
	for (const name of names)
		expect(
			list.some((line) => line.includes(name)),
			name
		).toBe(true);
});
