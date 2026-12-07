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

	test('the (client) and (moment) route groups follow the client rule (ENC-SHELL-001)', () => {
		for (const file of ['src/routes/(client)/+layout.svelte', 'src/routes/(moment)/turn/+page.svelte']) {
			expect(ids(file, "<script lang='ts'>import x from '$lib/tv/y';</script>"), file).toEqual([
				'no-restricted-imports:2'
			]);
			expect(ids(file, "<script lang='ts'>import x from '$lib/admin/y';</script>"), file).toEqual([
				'no-restricted-imports:2'
			]);
			expect(ids(file, "<script lang='ts'>import x from '$lib/client/shell/session';</script>"), file).toEqual([]);
		}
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
	test('TVS-25: requestIdleCallback too, in the new TV route, its components and the stage', () => {
		const idle = '<script lang="ts">requestIdleCallback(() => {});\nself.requestAnimationFrame(() => {});</script>';
		for (const file of ['src/routes/tv/+page.svelte', 'src/lib/tv/TvApp.svelte', 'src/lib/tv/stage/X.svelte'])
			expect(ids(file, idle), file).toEqual(['no-restricted-globals:2', 'no-restricted-properties:2']);
	});
	test('no TV file is allow-listed since the switch (ENC-TVC-090); setTimeout holds pass', () => {
		expect(ids('src/lib/tv/LyricsOverlay.svelte', `<script>${code}</script>`)).toEqual([
			'no-restricted-globals:2',
			'no-restricted-properties:2'
		]);
		expect(ids('src/lib/tv/rotation-clock.ts', 'setTimeout(() => {}, 6000);')).toEqual([]);
	});
	test('no-restricted-globals is an error in the repo config for the new TV', async () => {
		const eslint = new ESLint({ cwd: core });
		const cfg = await eslint.calculateConfigForFile(resolve(core, 'src/lib/tv/TvApp.svelte'));
		expect(cfg.rules['no-restricted-globals'][0]).toBe(2);
	});
});

describe('TV-53 no Svelte transitions on the TV', () => {
	const motion = (attr: string) => `<script lang="ts">let o = $state(true);</script>{#if o}<div ${attr}></div>{/if}`;
	test.each(['transition:fade', 'in:fly', 'out:fade', 'animate:flip'])('`%s` fails in a TV component', (attr) => {
		const [m, ...rest] = lint('src/lib/tv/stage/X.svelte', motion(attr));
		expect(rest).toEqual([]);
		expect(`${m.ruleId}:${m.severity}`).toBe('encore-tv/no-transitions:2');
		expect(m.message).toContain('TV-53');
		expect(m.message).toContain(`\`${attr.split(':')[0]}:\``);
	});
	test.each(['svelte/transition', 'svelte/animate'])('importing %s fails in src/routes/tv', (name) => {
		const [m] = lint('src/routes/tv/x.ts', `import * as m from '${name}';\nexport { m };`);
		expect(m.ruleId).toBe('no-restricted-imports');
		expect(m.message).toContain('TV-53');
	});
	test('the phone may still use them, and a CSS class or WAAPI passes on the TV', () => {
		expect(ids('src/lib/client/X.svelte', motion('transition:fade'))).toEqual([]);
		expect(ids('src/lib/client/x.ts', "import { fade } from 'svelte/transition';\nexport { fade };")).toEqual([]);
		expect(ids('src/lib/tv/stage/X.svelte', motion('class:on={o}'))).toEqual([]);
	});
	test('the rule is an error in the repo config', async () => {
		const eslint = new ESLint({ cwd: core });
		const cfg = await eslint.calculateConfigForFile(resolve(core, 'src/lib/tv/TvApp.svelte'));
		expect(cfg.rules['encore-tv/no-transitions'][0]).toBe(2);
	});
});

describe('AR-36 no literal UI strings', () => {
	test('a literal string in a client .svelte file is an error (ENC-CLN-005)', () => {
		const msgs = lint('src/lib/client/New.svelte', '<button title="Close">Add song</button>');
		expect(msgs.map((m) => `${m.ruleId}:${m.severity}`)).toEqual([
			'encore/no-literal-ui-strings:2',
			'encore/no-literal-ui-strings:2'
		]);
	});
	test('a TV, admin or enc part fails too; only TvIcon, which predates the catalogue, stays silent', () => {
		for (const file of ['src/lib/tv/stage/New.svelte', 'src/lib/tv/TvLobby.svelte', 'src/lib/admin/X.svelte'])
			expect(ids(file, '<p>Hi</p>'), file).toEqual(['encore/no-literal-ui-strings:2']);
		expect(ids('src/lib/components/enc/X.svelte', '<p>Hi</p>')).toEqual(['encore/no-literal-ui-strings:2']);
		expect(ids('src/lib/tv/TvIcon.svelte', '<p>Hi</p>')).toEqual([]);
	});
	test('no-literal-ui-strings is an error in the repo config that bun run lint uses', async () => {
		const eslint = new ESLint({ cwd: core });
		const cfg = await eslint.calculateConfigForFile(resolve(core, 'src/lib/client/host/LockedSheet.svelte'));
		expect(cfg.rules['encore/no-literal-ui-strings'][0]).toBe(2);
	});
	test('aria-hidden glyphs, mustaches and style text pass', () => {
		const code = '<p><span aria-hidden="true">·</span>{t.x}</p>\n<style>p { color: red; }</style>';
		expect(ids('src/lib/client/New.svelte', code)).toEqual([]);
	});
});

describe('02 C8: new screens use the Encore button set', () => {
	const button = (attrs: string) => `<Button ${attrs}>{t.x}</Button>`;
	const c8 = (file: string, attrs: string) => ids(file, button(attrs)).filter((id) => id.startsWith('encore-c8/'));
	const NEW = ['src/lib/client/turn/X.svelte', 'src/lib/components/enc/X.svelte', 'src/lib/tv/stage/X.svelte'];
	test.each(['variant="ghost"', 'variant="default"', "variant={'outline'}", 'size="sm"', 'size="blockLg"'])(
		'a new-screen file fails on %s',
		(attrs) => {
			for (const file of NEW) expect(c8(file, attrs)).toEqual(['encore-c8/enc-button-props:2']);
		}
	);
	test('every Encore variant and size passes', () => {
		for (const v of ['primary', 'secondary', 'quiet', 'add', 'ok', 'danger'])
			for (const s of ['action', 'tall', 'tap', 'mini', 'icon'])
				expect(c8('src/lib/admin/X.svelte', `variant="${v}" size="${s}"`)).toEqual([]);
	});
	test('C-BTN-02: disabled without disabledReason fails; with it, or disabled={false}, passes', () => {
		expect(c8('src/lib/client/X.svelte', 'disabled')).toEqual(['encore-c8/enc-button-props:2']);
		expect(c8('src/lib/client/X.svelte', 'disabled={busy}')).toEqual(['encore-c8/enc-button-props:2']);
		expect(c8('src/lib/client/X.svelte', 'disabled={busy} disabledReason={t.y}')).toEqual([]);
		expect(c8('src/lib/client/X.svelte', 'disabled={false}')).toEqual([]);
	});
	// There is one set now, so the types hold every file to its names; the rule's reach is C-BTN-02's.
	test('the rule does not reach a file outside the new-screen folders', () => {
		expect(c8('src/lib/components/SongRow.svelte', 'variant="ghost" size="sm" disabled')).toEqual([]);
	});
	test('every literal a conditional or fallback can yield is checked; an unknowable value is left to the types', () => {
		const file = 'src/lib/client/X.svelte';
		expect(c8(file, "variant={on ? 'primary' : 'ghost'}")).toEqual(['encore-c8/enc-button-props:2']);
		expect(c8(file, "variant={on ? 'primary' : 'quiet'}")).toEqual([]);
		expect(c8(file, "size={big && 'lg'}")).toEqual(['encore-c8/enc-button-props:2']);
		expect(c8(file, "size={s ?? 'tap'}")).toEqual([]);
		expect(c8(file, 'variant={`outline`}')).toEqual(['encore-c8/enc-button-props:2']);
		expect(c8(file, 'variant={v}')).toEqual([]);
	});
	test('an aliased, Root or namespace import of ui/button is held to the same set', () => {
		const file = 'src/lib/client/X.svelte';
		const withImport = (imp: string, tag: string) =>
			ids(file, `<script>\n\timport ${imp};\n</script>\n<${tag} variant="ghost">{t.x}</${tag}>`).filter((id) =>
				id.startsWith('encore-c8/')
			);
		const wrong = ['encore-c8/enc-button-props:2'];
		expect(withImport("{ Button as Cta } from '$lib/components/ui/button'", 'Cta')).toEqual(wrong);
		expect(withImport("{ Root } from '$lib/components/ui/button/index.js'", 'Root')).toEqual(wrong);
		expect(withImport("Btn from '$lib/components/ui/button/button.svelte'", 'Btn')).toEqual(wrong);
		expect(withImport("* as B from '$lib/components/ui/button'", 'B.Button')).toEqual(wrong);
		expect(withImport("* as B from '$lib/components/ui/button'", 'B.Root')).toEqual(wrong);
		// Another component that happens to take a `variant` is not a Button.
		expect(withImport("Chip from '$lib/components/enc/Chip.svelte'", 'Chip')).toEqual([]);
	});
});
