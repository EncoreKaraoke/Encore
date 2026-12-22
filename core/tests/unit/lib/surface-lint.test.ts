import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import svelteParser from 'svelte-eslint-parser';
import { layerRules, surfaceRules } from '../../../config/eslint-surfaces.mjs';
import { iconRules } from '../../../config/eslint-icons.mjs';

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
		"import { t } from '$lib/copy/en-admin';",
		"import { home } from '$lib/copy/admin/home';"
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
		expect(ids('src/lib/client/x.ts', "import { home } from '$lib/copy/admin/home';")).toEqual([
			'no-restricted-imports:2'
		]);
		expect(ids('src/lib/admin/x.ts', "import x from '$lib/client/y';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/party/x.ts', "import x from '$lib/components/enc/Row.svelte';")).toEqual([
			'no-restricted-imports:2'
		]);
		expect(ids('src/lib/party/types.ts', "import x from '$lib/server/db';")).toEqual(['no-restricted-imports:2']);
		expect(ids('src/lib/client/x.ts', "import x from '$lib/party/store.svelte';")).toEqual([]);
	});

	test('#5852: the view takes its words from the screen, except the song tags the TV shares', () => {
		const E = ['no-restricted-imports:2'];
		expect(ids('src/lib/party/ops.ts', "import { en } from '../copy/en';")).toEqual(E);
		expect(ids('src/lib/party/x.ts', "import { t } from '$lib/copy';")).toEqual(E);
		expect(ids('src/lib/party/x.ts', "import { room } from '$lib/copy/phone/room';")).toEqual(E);
		expect(ids('src/lib/party/song-view.ts', "import { enSongTags } from '$lib/copy/en-song-tags';")).toEqual([]);
	});

	test('API-07: no room socket or realtime module reads the admin session or the host check; ws/admin.ts does', () => {
		for (const file of ['src/lib/server/ws/room.ts', 'src/lib/server/realtime/hub.ts']) {
			expect(ids(file, "import { readAdminSession } from '../admin/session';"), file).toEqual([
				'no-restricted-imports:2'
			]);
			expect(ids(file, "import { hostByTokens } from '$lib/server/host-check';"), file).toEqual([
				'no-restricted-imports:2'
			]);
		}
		expect(ids('src/lib/server/ws/admin.ts', "import { x } from '../admin/session';")).toEqual([]);
		expect(ids('src/lib/server/ws/room.ts', "import { x } from '../rooms/session-keys';")).toEqual([]);
	});

	test('API-07: a dynamic import() of either is refused too, and the barrel and toast bans still hold there', () => {
		// As eslint.config.mjs orders them: the icon block's `no-restricted-syntax` comes last.
		const all = new Linter({ cwd: core });
		const full: Linter.Config[] = [...config, ...iconRules];
		const of = (file: string, code: string) =>
			all.verify(code, full, { filename: resolve(core, file) }).map((m) => `${m.ruleId}:${m.severity}`);
		for (const file of ['src/lib/server/ws/phone.ts', 'src/lib/server/realtime/line-cmd.ts']) {
			expect(of(file, "void import('../admin/session');"), file).toEqual(['no-restricted-syntax:2']);
			expect(of(file, "void import('$lib/server/host-check.ts');"), file).toEqual(['no-restricted-syntax:2']);
			expect(of(file, "import { X } from '@lucide/svelte';"), file).toEqual(['no-restricted-syntax:2']);
			expect(of(file, "import { toast } from 'svelte-sonner';"), file).toEqual(['no-restricted-syntax:2']);
			expect(of(file, "void import('../rooms/session-keys');"), file).toEqual([]);
		}
		expect(of('src/lib/server/ws/admin.ts', "void import('../admin/session');")).toEqual([]);
	});

	test('public-origin.ts takes only types from app.ts', () => {
		const file = 'src/lib/server/public-origin.ts';
		expect(ids(file, "import { getApp } from './app';")).toEqual(['no-restricted-imports:2']);
		expect(ids(file, "import type { EncoreApp } from './app';")).toEqual([]);
	});

	test('CLAIM 13: the root error page imports neither the phone catalogue nor the Button', () => {
		const page = (code: string) => ids('src/routes/+error.svelte', `<script lang='ts'>${code}</script>`);
		expect(page("import { t } from '$lib/copy';")).toEqual(['no-restricted-imports:2']);
		expect(page("import { Button } from '$lib/components/ui/button';")).toEqual(['no-restricted-imports:2']);
		expect(page("import { enError } from '$lib/copy/en-error';")).toEqual([]);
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

describe('#5852 layers, in warn mode for structure:count', () => {
	const W = ['encore-layers/imports:1'];
	const svelte = (code: string) => `<script lang='ts'>${code}</script>`;
	const withLayers: Linter.Config[] = [...config, ...layerRules];
	const ids = (file: string, code: string) =>
		linter.verify(code, withLayers, { filename: resolve(core, file) }).map((m) => `${m.ruleId}:${m.severity}`);
	test('a shared part importing copy or the store warns; a view type does not', () => {
		expect(ids('src/lib/components/enc/X.svelte', svelte("import { t } from '$lib/copy';"))).toEqual(W);
		expect(ids('src/lib/components/X.ts', "import { party } from '../party/store.svelte';")).toEqual(W);
		expect(ids('src/lib/components/X.ts', "import type { PersonView } from '$lib/party/types';")).toEqual([]);
	});
	test('a screen component importing the contract warns, types too; its .ts helpers and admin do not', () => {
		for (const file of ['src/lib/client/X.svelte', 'src/lib/tv/X.svelte', 'src/routes/(moment)/turn/+page.svelte'])
			expect(ids(file, svelte("import type { Phase } from '$lib/contract';")), file).toEqual(W);
		expect(ids('src/lib/client/x.ts', "import { controlOf } from '$lib/contract';")).toEqual([]);
		expect(ids('src/lib/admin/X.svelte', svelte("import type { Phase } from '$lib/contract';"))).toEqual([]);
	});
	test('the contract imports nothing above it', () => {
		expect(ids('src/lib/contract/x.ts', "import { t } from '$lib/copy';")).toEqual(W);
		expect(ids('src/lib/contract/x.ts', "import type { RoomControl } from './roles';")).toEqual([]);
	});
	test('a layer warning leaves the AR-06 error on the same file in force', () => {
		const code = svelte("import x from '$lib/tv/y';\nimport type { Phase } from '$lib/contract';");
		expect(ids('src/lib/client/X.svelte', code)).toEqual(['no-restricted-imports:2', ...W]);
	});
	test('a gallery is a fixture: it may import copy and the store', () => {
		const code = svelte("import { t } from '$lib/copy';\nimport { party } from '$lib/party/store.svelte';");
		expect(ids('src/lib/components/enc/X.gallery.svelte', code)).toEqual([]);
	});
});

describe('#5852 layers, as errors in bun run lint', () => {
	const svelte = (code: string) => `<script lang='ts'>${code}</script>`;
	const E = ['encore-layers/imports:2'];
	test('each layer fails outside its still-list', () => {
		expect(ids('src/lib/components/enc/X.svelte', svelte("import { t } from '$lib/copy';"))).toEqual(E);
		expect(ids('src/lib/client/X.svelte', svelte("import type { Phase } from '$lib/contract';"))).toEqual(E);
		expect(ids('src/lib/contract/x.ts', "import { t } from '$lib/copy';")).toEqual(E);
	});
	test('a shared part never imports a screen module, types included; its gallery may', () => {
		const layout = svelte("import { layout } from '$lib/client/layout.svelte';");
		expect(ids('src/lib/components/enc/sheet/ResponsiveSheet.svelte', layout)).toEqual(E);
		expect(ids('src/lib/components/enc/sheet/x.ts', "import { f } from '../../../client/shell/focus';")).toEqual(E);
		const type = "import type { DrawerPart } from '$lib/client/drawer/snaps';";
		expect(ids('src/lib/components/enc/x.ts', type)).toEqual(E);
		expect(ids('src/lib/components/enc/X.gallery.svelte', layout)).toEqual([]);
		expect(ids('src/lib/components/enc/x.ts', "import { viewport } from './viewport.svelte';")).toEqual([]);
	});
	test('the still-listed files and the galleries are left to structure:count; the parts list no file', () => {
		const copy = svelte("import { t } from '$lib/copy';");
		expect(ids('src/lib/components/enc/settings/SettingsRow.svelte', copy)).toEqual(E);
		expect(ids('src/lib/components/enc/X.gallery.svelte', copy)).toEqual([]);
		const contract = svelte("import type { Phase } from '$lib/contract';");
		expect(ids('src/lib/client/drawer/PartyNowCard.svelte', contract)).toEqual([]);
	});
	test('outside realtime/, server code reads the room through the realtime facade, types too', () => {
		expect(ids('src/lib/server/media/x.ts', "import { endStage } from '../realtime/player';")).toEqual(E);
		expect(ids('src/lib/server/ws/x.ts', "import type { HubDeps } from '../realtime/hub';")).toEqual(E);
		expect(ids('src/routes/api/x/+server.ts', "import { phaseState } from '$lib/server/realtime/phases';")).toEqual(E);
		expect(ids('src/lib/server/media/x.ts', "import { endStage } from '../realtime';")).toEqual([]);
		expect(ids('src/routes/api/x/+server.ts', "import { phaseState } from '$lib/server/realtime';")).toEqual([]);
		expect(ids('src/lib/server/realtime/x.ts', "import { endStage } from './player';")).toEqual([]);
		// Still-listed: Playwright loads it under Node, where the facade's bun:sqlite cannot load.
		const deep = "import { lyricsUrlOf } from '../realtime/room-turns';";
		expect(ids('src/lib/server/tv/tv-snapshot.ts', deep)).toEqual([]);
	});
	test('a file directly under server/ reads `./realtime`, not `./realtime/<module>`, but the composition root', () => {
		expect(ids('src/lib/server/x.ts', "import { publishQueue } from './realtime/player';")).toEqual(E);
		expect(ids('src/lib/server/x.ts', "import type { HubDeps } from './realtime/hub';")).toEqual(E);
		expect(ids('src/lib/server/x.ts', "import { publishQueue } from './realtime';")).toEqual([]);
		for (const file of ['compose.ts', 'app-wiring.ts', 'app-type.ts'])
			expect(ids(`src/lib/server/${file}`, "import type { HubDeps } from './realtime/hub';"), file).toEqual([]);
	});
	test('only a repository or db/ reads the schema or drizzle-orm, types too', () => {
		const P = ['encore-layers/persistence:2'];
		expect(ids('src/lib/server/media/x.ts', "import { media } from '../db/schema';")).toEqual(P);
		expect(ids('src/routes/api/x/+server.ts', "import { eq } from 'drizzle-orm';")).toEqual(P);
		expect(ids('src/lib/server/media/x.ts', "import type { SQL } from 'drizzle-orm';")).toEqual(P);
		const sub = "import { sqliteTable } from 'drizzle-orm/sqlite-core';";
		expect(ids('src/lib/server/media/x.ts', sub)).toEqual(P);
		expect(ids('src/lib/server/media/repository.ts', "import { media } from '../db/schema';")).toEqual([]);
		expect(ids('src/lib/server/songs/search-log-repository.ts', "import { eq } from 'drizzle-orm';")).toEqual([]);
		expect(ids('src/lib/server/db/migrate.ts', "import { media } from './schema';")).toEqual([]);
	});
	test("another domain's repository is reached by type only; its own folder and other repositories pass", () => {
		const R = ['encore-layers/repositories:2'];
		expect(ids('src/lib/server/admin/x.ts', "import { FAILED_TONIGHT_MS } from '../jobs/repository';")).toEqual(R);
		expect(ids('src/lib/server/x.ts', "import { hashToken } from './singers/repository';")).toEqual(R);
		const limits = "import { NOTE_MAX } from '$lib/server/songs/lyrics-reports-repository';";
		expect(ids('src/routes/api/x/+server.ts', limits)).toEqual(R);
		const odd = "import { X } from '$lib/server/v2_jobs/batch_2/repository';";
		expect(ids('src/routes/api/x/+server.ts', odd)).toEqual(R);
		expect(ids('src/lib/server/admin/x.ts', "import type { JobRepository } from '../jobs/repository';")).toEqual([]);
		expect(ids('src/lib/server/jobs/x.ts', "import { OUTSTANDING_CHAIN } from './repository';")).toEqual([]);
		const night = "import { openNight } from '../nights/open-night-repository';";
		expect(ids('src/lib/server/rooms/repository.ts', night)).toEqual([]);
		// Still-listed: the composition root builds every repository, KeySessions included (#6025).
		expect(ids('src/lib/server/compose.ts', "import { JobRepository } from './jobs/repository';")).toEqual([]);
		const keys = "import { KeySessions } from './admin/key-sessions-repository';";
		expect(ids('src/lib/server/host-key.ts', keys)).toEqual(R);
		const keyType = "import type { KeySessions } from './admin/key-sessions-repository';";
		expect(ids('src/lib/server/host-key.ts', keyType)).toEqual([]);
		// Its own rule id, so on the same file the realtime layer still reports alongside it.
		const both = "import { JobRepository } from '../jobs/repository';\nimport { endStage } from '../realtime/player';";
		expect(ids('src/lib/server/media/x.ts', both)).toEqual(['encore-layers/repositories:2', 'encore-layers/imports:2']);
	});
	test('the repo config that bun run lint uses has the layer as an error', async () => {
		const eslint = new ESLint({ cwd: core });
		const cfg = await eslint.calculateConfigForFile(resolve(core, 'src/lib/client/host/LockedSheet.svelte'));
		expect(cfg.rules['encore-layers/imports'][0]).toBe(2);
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

describe('C-BTN-02: a disabled Button says why', () => {
	const button = (attrs: string) => `<Button ${attrs}>{t.x}</Button>`;
	const c8 = (file: string, attrs: string) => ids(file, button(attrs)).filter((id) => id.startsWith('encore-c8/'));
	const NEW = ['src/lib/client/turn/X.svelte', 'src/lib/components/enc/X.svelte', 'src/lib/tv/stage/X.svelte'];
	test('disabled without disabledReason fails; with it, or disabled={false}, passes', () => {
		for (const file of NEW) {
			expect(c8(file, 'disabled')).toEqual(['encore-c8/enc-button-props:2']);
			expect(c8(file, 'disabled={busy}')).toEqual(['encore-c8/enc-button-props:2']);
			expect(c8(file, 'disabled={busy} disabledReason={t.y}')).toEqual([]);
			expect(c8(file, 'disabled={false}')).toEqual([]);
		}
	});
	// ENC-CLN-001: the old button set is gone, so ui/button's types hold every file to the Encore names, and the
	// new-screen-only variant and size checks are gone from the rule.
	test('the rule no longer reads variant or size', () => {
		for (const attrs of ['variant="ghost"', "variant={'outline'}", 'size="sm"', "size={big && 'lg'}"])
			expect(c8('src/lib/client/X.svelte', attrs)).toEqual([]);
	});
	test('the rule does not reach a file outside the new-screen folders', () => {
		expect(c8('src/lib/components/SongRow.svelte', 'disabled')).toEqual([]);
	});
	test('an aliased, Root or namespace import of ui/button is held to C-BTN-02 too', () => {
		const file = 'src/lib/client/X.svelte';
		const withImport = (imp: string, tag: string) =>
			ids(file, `<script>\n\timport ${imp};\n</script>\n<${tag} disabled>{t.x}</${tag}>`).filter((id) =>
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
