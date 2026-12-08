// The phone layout loads its <Toaster> only when `$lib/ui/toast` says a toast is wanted (#1309), so a `toast`
// imported straight from 'svelte-sonner' would push into a store no Toaster shows until some other toast loads it,
// and a second eager Toaster would put the whole toaster back on every phone tab. Those are lint rules
// (config/eslint-icons.mjs, eslint-surfaces.mjs), run here on in-memory files against the repo's own blocks. The lazy
// load itself, its retry and its offline cases are probe/toast-lazy.spec.ts.
import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import svelteParser from 'svelte-eslint-parser';
import { at } from '$test';
import { iconRules } from '../../../config/eslint-icons.mjs';
import { surfaceRules } from '../../../config/eslint-surfaces.mjs';

const linter = new Linter({ cwd: at() });
const config: Linter.Config[] = [
	{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
	{ files: ['**/*.svelte'], languageOptions: { parser: svelteParser, parserOptions: { parser: tseslint.parser } } },
	...surfaceRules,
	...iconRules
];
const ids = (file: string, code: string) =>
	linter.verify(code, config, { filename: at(file) }).map((m) => `${m.ruleId}:${m.severity}`);

describe('#1309: sonner only through $lib/ui/toast, the toaster only lazily', () => {
	test.each([
		"import { toast } from 'svelte-sonner';",
		"import * as s from 'svelte-sonner';",
		"const s = import('svelte-sonner');",
		"import { SonnerToaster } from '$lib/components/ui/sonner';",
		"const t = import('$lib/components/ui/sonner');"
	])('a guest file is refused %s', (code) => {
		expect(ids('src/lib/client/x.ts', code)).toEqual(['no-restricted-syntax:2']);
	});

	test('type-only imports are fine, and the wrapper may import sonner', () => {
		expect(ids('src/lib/client/x.ts', "import type { SonnerToaster } from '$lib/components/ui/sonner';")).toEqual([]);
		expect(ids('src/lib/ui/toast.ts', "import { toast as sonner } from 'svelte-sonner';")).toEqual([]);
		// The barrel rule still holds in the wrapper.
		expect(ids('src/lib/ui/toast.ts', "import { X } from '@lucide/svelte';")).toEqual(['no-restricted-syntax:2']);
	});

	test("admin doesn't toast through the guest wrapper: its EncToaster draws only the enc toast API", () => {
		expect(ids('src/lib/admin/x.ts', "import { toast } from '$lib/ui/toast';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/routes/admin/x.ts', "import { toast } from '$lib/ui/toast';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/client/x.ts', "import { toast } from '$lib/ui/toast';")).toEqual([]);
	});
});
