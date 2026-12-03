import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import svelteParser from 'svelte-eslint-parser';
import { surfaceRules } from '../../../config/eslint-surfaces.mjs';

// AR-06, AR-36 and TV-29 lint rules, run on in-memory files against the exact blocks the repo config uses.
const core = resolve(import.meta.dir, '../../..');
const linter = new Linter({ cwd: core });
const config: Linter.Config[] = [
	{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
	{
		files: ['**/*.svelte'],
		languageOptions: { parser: svelteParser, parserOptions: { parser: tseslint.parser } }
	},
	...surfaceRules
];
const lint = (file: string, code: string) => linter.verify(code, config, { filename: resolve(core, file) });
const ids = (file: string, code: string) => lint(file, code).map((m) => `${m.ruleId}:${m.severity}`);

describe('AR-06 surface imports', () => {
	test('a tv file importing $lib/client fails with the AR-06 message', () => {
		const [m] = lint('src/lib/tv/x.ts', "import { a } from '$lib/client/x';\nexport { a };");
		expect(m.ruleId).toBe('no-restricted-imports');
		expect(m.severity).toBe(2);
		expect(m.message).toContain('AR-06');
	});

	test.each([
		"import x from '../client/x';",
		"import x from '$lib/admin/y';",
		"import x from '$lib/components/ui/dialog';",
		"import x from '$lib/components/enc/sheet/Sheet.svelte';",
		"import { toast } from 'svelte-sonner';",
		"import QR from 'qrcode';",
		"import { X } from '@lucide/svelte';",
		"import { t } from '$lib/copy/en-admin';"
	])('tv rejects %s', (code) => {
		expect(ids('src/lib/tv/x.ts', code)).toEqual(['no-restricted-imports:2']);
	});

	test('tv may import one lucide icon, a shared primitive and the server may use qrcode', () => {
		expect(ids('src/lib/tv/x.ts', "import X from '@lucide/svelte/icons/x';")).toEqual([]);
		expect(ids('src/routes/tv/x.ts', "import { Button } from '$lib/components/ui/button';")).toEqual([]);
		expect(ids('src/routes/tv/+page.server.ts', "import QR from 'qrcode';")).toEqual([]);
	});

	test('client may not import admin or tv; admin may not import client; party stays UI-free', () => {
		expect(ids('src/lib/client/x.ts', "import x from '$lib/tv/y';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/client/x.ts', "import x from '../admin/y';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/admin/x.ts', "import x from '$lib/client/y';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/party/x.ts', "import x from '$lib/components/enc/Row.svelte';")).toEqual([
			'no-restricted-imports:2'
		]);
		expect(ids('src/lib/party/types.ts', "import x from '$lib/server/db';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/client/x.ts', "import x from '$lib/party/store.svelte';")).toEqual([]);
	});

	test('no-restricted-imports is an error in the repo config that bun run lint uses', async () => {
		const eslint = new ESLint({ cwd: core });
		const cfg = await eslint.calculateConfigForFile(resolve(core, 'src/lib/tv/x.ts'));
		expect(cfg.rules['no-restricted-imports'][0]).toBe(2);
	});
});

describe('TV-29 one rAF scheduler', () => {
	const code = 'requestAnimationFrame(() => {});\nwindow.setInterval(() => {}, 1000);';
	test('requestAnimationFrame and setInterval fail in src/lib/tv/foo.ts', () => {
		expect(ids('src/lib/tv/foo.ts', code)).toEqual(['no-restricted-globals:2', 'no-restricted-properties:2']);
	});
	test('they pass in src/lib/tv/frame.ts and outside the TV', () => {
		expect(ids('src/lib/tv/frame.ts', code)).toEqual([]);
		expect(ids('src/lib/client/foo.ts', code)).toEqual([]);
	});
});

describe('AR-36 no literal UI strings', () => {
	test('a literal string in a client .svelte file is a warning, not an error', () => {
		const msgs = lint('src/lib/client/New.svelte', '<button title="Close">Add song</button>');
		expect(msgs.map((m) => `${m.ruleId}:${m.severity}`)).toEqual([
			'encore/no-literal-ui-strings:1',
			'encore/no-literal-ui-strings:1'
		]);
	});
	test('a new TV file warns; the old TV components stay silent', () => {
		expect(ids('src/lib/tv/stage/New.svelte', '<p>Hi</p>')).toEqual(['encore/no-literal-ui-strings:1']);
		expect(ids('src/lib/tv/TvLobby.svelte', '<p>Hi</p>')).toEqual([]);
	});
	test('aria-hidden glyphs, mustaches and style text pass', () => {
		const code = '<p><span aria-hidden="true">·</span>{t.x}</p>\n<style>p { color: red; }</style>';
		expect(ids('src/lib/client/New.svelte', code)).toEqual([]);
	});
});
