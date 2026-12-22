// Surface split lint rules (AR-06, AR-36, TV-29). Kept apart from eslint.config.mjs so the unit test can lint
// against these exact blocks without the type-aware ones.
import tseslint from 'typescript-eslint';

// Matches `$lib/<dir>`, a relative `../<dir>` and any `…/lib/<dir>`, with or without a deeper path.
const lib = (dir) => `^(\\$lib/|(\\.\\./)+|.*/lib/)${dir}(/|$)`;

const AR06 = 'AR-06: library code is split by surface';

const TV_IMPORTS = {
	paths: [
		{ name: 'svelte-sonner', message: `${AR06}; no toasts on /tv.` },
		{ name: 'qrcode', message: `${AR06}; the TV QR SVG is rendered on the server.` },
		{ name: '@lucide/svelte', message: `${AR06}; import one icon from @lucide/svelte/icons/<name>, not the barrel.` },
		// TV-53 (04 §11): motion on /tv is CSS keyframes or WAAPI, never Svelte's.
		...['svelte/transition', 'svelte/animate'].map((name) => ({
			name,
			message: 'TV-53: no Svelte transitions on /tv; use CSS keyframes or the Web Animations API.'
		}))
	],
	patterns: [
		{ regex: lib('(client|admin)'), message: `${AR06}; /tv must not import client or admin code.` },
		{
			regex: lib('components/ui/(dialog|input-otp|toggle-group|native-select|slider)'),
			message: `${AR06}; that UI primitive is not used on /tv.`
		},
		{ regex: lib('components/enc/sheet'), message: `${AR06}; sheets are not used on /tv.` },
		{ regex: lib('copy/(en-admin|admin)'), message: 'AR-37a: admin copy is imported only by admin code.' }
	]
};

const CLIENT_IMPORTS = {
	patterns: [
		{ regex: lib('(admin|tv)'), message: `${AR06}; client code must not import admin or tv code.` },
		{ regex: lib('copy/(en-admin|admin)'), message: 'AR-37a: admin copy is imported only by admin code.' }
	]
};

const ADMIN_IMPORTS = {
	// Admin's EncToaster draws only the enc toast API; the guest wrapper's toasts would come out bare.
	paths: [
		{ name: '$lib/ui/toast', allowTypeImports: true, message: 'ADM-SH-01: admin toasts through the enc toast API.' }
	],
	patterns: [{ regex: lib('(client|tv)'), message: 'ADM-SH-01: admin code must not import client or tv code.' }]
};

const PARTY_IMPORTS = {
	paths: ['svelte-sonner', 'bits-ui', '@lucide/svelte'].map((name) => ({
		name,
		message: `${AR06}; src/lib/party is UI-free.`
	})),
	patterns: [
		{ regex: lib('(components|client|admin|tv)'), message: `${AR06}; src/lib/party is UI-free.` },
		{ regex: lib('server'), message: `${AR06}; src/lib/party is shared with the browser, so no server code.` },
		{ regex: '^@lucide/svelte/', message: `${AR06}; src/lib/party is UI-free.` },
		// The song tags' own words are the one exception: the store builds the song view, and /tv imports the store.
		{
			regex: lib('copy(?!/en-song-tags$)'),
			allowTypeImports: true,
			message: 'Layers (#5852): the view takes its words from the screen (see OpWords); only screens import $lib/copy.'
		}
	]
};

// TVS-25: frames go through onFrame(); holds are setTimeouts (the new TV's through rotation-clock.ts). Nothing else.
const TV29 = 'TV-29: one rAF scheduler; register through onFrame() in $lib/tv/frame.ts.';
const TV_SCHEDULERS = ['requestAnimationFrame', 'setInterval', 'requestIdleCallback'];
const TV_GLOBALS = TV_SCHEDULERS.map((name) => ({ name, message: TV29 }));
const TV_PROPERTIES = ['window', 'globalThis', 'self'].flatMap((object) =>
	TV_SCHEDULERS.map((property) => ({ object, property, message: TV29 }))
);

// shortcut: TvIcon predates the copy catalogue; it leaves this list when its words move to en-tv.ts.
const TV_LEGACY_COPY = ['TvIcon'].map((name) => `src/lib/tv/${name}.svelte`);

// Text a user would read: element text, and the attributes a screen reader or tooltip shows.
const UI_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label']);

function ariaHidden(node) {
	for (let n = node.parent; n; n = n.parent) {
		if (n.type !== 'SvelteElement') continue;
		const attr = n.startTag.attributes.find((a) => a.type === 'SvelteAttribute' && a.key.name === 'aria-hidden');
		if (!attr) continue;
		const v = attr.value.length === 1 && attr.value[0].type === 'SvelteLiteral' ? attr.value[0].value : 'true';
		if (v !== 'false') return true;
	}
	return false;
}

const noLiteralUiStrings = {
	meta: {
		type: 'suggestion',
		docs: { description: 'AR-36: UI text comes from $lib/copy, never literal strings in markup.' },
		schema: [],
		messages: { literal: 'AR-36: use a copy key from $lib/copy instead of the literal "{{text}}".' }
	},
	create(context) {
		const report = (node, text) =>
			context.report({ node, messageId: 'literal', data: { text: text.trim().slice(0, 40) } });
		return {
			SvelteText(node) {
				if (!/\S/.test(node.value)) return;
				if (node.parent.type === 'SvelteStyleElement' || node.parent.type === 'SvelteScriptElement') return;
				if (!ariaHidden(node)) report(node, node.value);
			},
			SvelteAttribute(node) {
				if (!UI_ATTRS.has(node.key.name)) return;
				const text = node.value.map((v) => (v.type === 'SvelteLiteral' ? v.value : '')).join('');
				if (/\S/.test(text) && !ariaHidden(node)) report(node, text);
			}
		};
	}
};

// C-BTN-02: a disabled Button says why, in the new-screen folders.
const BUTTON_MODULE = /(^|\/)components\/ui\/button(\/index(\.js)?|\/button\.svelte)?$/;

/** `Button`, `B.Root` and the like, as the element tag spells it. */
const tagName = (n) =>
	n.type === 'Identifier'
		? n.name
		: n.type === 'SvelteMemberExpressionName'
			? `${tagName(n.object)}.${n.property.name}`
			: '';

// ENC-CLN-001: the old button set is gone and ui/button's types hold only the Encore variants and sizes, so the
// new-screen-only variant and size checks went with it. What stays is C-BTN-02.
const encButtonProps = {
	meta: {
		type: 'problem',
		docs: { description: 'C-BTN-02: a disabled button says why.' },
		schema: [],
		messages: { reason: 'C-BTN-02: a disabled Button needs disabledReason, shown beside it.' }
	},
	create(context) {
		// The tags that render ui/button: `Button` always, plus whatever the file imports it as (`{ Button as B }`,
		// `{ Root }`, the default of button.svelte, or `* as B` used as `B.Button` / `B.Root`).
		const tags = new Set(['Button']);
		const elements = [];
		const check = (node) => {
			const attrs = node.startTag.attributes.filter((a) => a.key && a.type !== 'SvelteSpreadAttribute');
			const named = (k) => attrs.find((a) => a.key.name === k);
			const disabled = named('disabled');
			const value = disabled?.type === 'SvelteAttribute' ? disabled.value : [];
			const isFalse =
				value.length === 1 && value[0].expression?.type === 'Literal' && value[0].expression.value === false;
			if (disabled && !isFalse && !named('disabledReason')) context.report({ node: disabled, messageId: 'reason' });
		};
		return {
			ImportDeclaration(node) {
				if (!BUTTON_MODULE.test(node.source.value)) return;
				for (const s of node.specifiers) {
					if (s.type === 'ImportNamespaceSpecifier')
						['Button', 'Root'].forEach((m) => tags.add(`${s.local.name}.${m}`));
					else if (s.type === 'ImportDefaultSpecifier') tags.add(s.local.name);
					else if (['Button', 'Root'].includes(s.imported.name)) tags.add(s.local.name);
				}
			},
			SvelteElement(node) {
				if (node.kind === 'component') elements.push(node);
			},
			// Imports may follow the markup in source order, so tags are matched once the file is read.
			'Program:exit'() {
				for (const node of elements) if (tags.has(tagName(node.name))) check(node);
			}
		};
	}
};

// TV-53 (04 §11): no `transition:`, `in:`, `out:` or `animate:` directive on /tv (the imports are in TV_IMPORTS).
const TV53 = 'TV-53: no Svelte transitions on /tv; use CSS keyframes or the Web Animations API.';
const noTvTransitions = {
	meta: {
		type: 'problem',
		docs: { description: TV53 },
		schema: [],
		messages: { directive: `${TV53} Found \`{{name}}:\`.` }
	},
	create(context) {
		return {
			SvelteDirective(node) {
				if (node.kind !== 'Transition' && node.kind !== 'Animation') return;
				const name =
					node.kind === 'Animation'
						? 'animate'
						: node.intro && !node.outro
							? 'in'
							: node.outro && !node.intro
								? 'out'
								: 'transition';
				context.report({ node, messageId: 'directive', data: { name } });
			}
		};
	}
};

// API-07 (D-45): a room control is never granted by an admin session, so only the admin channel reads it.
const ROOM_SOCKET_IMPORTS = {
	patterns: [
		{
			regex: '(^|/)(admin/session|host-check)(\\.[jt]s)?$',
			message: 'API-07: only ws/admin.ts reads the admin session or the host check.'
		}
	]
};
// public-origin.ts is read by app.ts, so a value import back would be a cycle at boot.
const PUBLIC_ORIGIN_IMPORTS = {
	paths: [{ name: './app', allowTypeImports: true, message: 'public-origin.ts takes no value from app.ts.' }]
};
// CLAIM 13: SvelteKit loads the root error page on every route, so it draws its action without the Button and
// takes its words from en-error, never the whole phone catalogue.
const ERROR_PAGE_IMPORTS = {
	paths: [{ name: '$lib/copy', message: 'CLAIM 13: the error page takes its words from $lib/copy/en-error.' }],
	patterns: [{ regex: lib('components/ui/button'), message: 'CLAIM 13: the error page uses ERROR_ACTION_CLASS.' }]
};

const NOT_SERVER = ['**/*.server.ts'];

// #5852 layers: contract -> view ($lib/party) -> parts (lib/components) -> screens. Each layer is an error in
// surfaceRules, except the files its `still` lists; `bun run structure:count` lints with the warn-mode blocks and
// prints what is left per layer (168 warnings at the start). A file leaves `still` when it stops reaching across, and
// none joins it. A gallery is a fixture, not a part, so it may import copy and the store. typescript-eslint's rule,
// under its own name, so these options never replace the AR-06 `no-restricted-imports` errors on the same files.
const LAYERS = 'Layers (#5852)';
const restricted = tseslint.plugin.rules['no-restricted-imports'];
const layerPlugin = { rules: { imports: restricted, persistence: restricted, repositories: restricted } };
const LAYER_RULES = [
	{
		name: 'parts',
		files: ['src/lib/components/**'],
		ignores: ['**/*.gallery.svelte'],
		still: [],
		patterns: [
			{
				regex: lib('(copy|party)'),
				allowTypeImports: true,
				message: `${LAYERS}: a shared part takes its words and data as props; only screens import $lib/copy and $lib/party.`
			},
			// Types too: a part never reads a screen module (its viewport and page heading are the kit's own).
			{
				regex: lib('client'),
				message: `${LAYERS}: a shared part never imports a screen module; move what it needs into the kit or take a prop.`
			}
		]
	},
	{
		name: 'screens',
		files: ['src/lib/{client,tv}/**/*.svelte', 'src/routes/{(client),(moment),tv}/**/*.svelte'],
		// The now-playing card is part of the song card redesign.
		still: ['src/lib/client/drawer/PartyNowCard.svelte'],
		patterns: [
			{ regex: lib('contract'), message: `${LAYERS}: a screen reads the room through $lib/party, not $lib/contract.` }
		]
	},
	{
		name: 'contract',
		files: ['src/lib/contract/**'],
		patterns: [
			{
				regex: lib('(party|components|client|tv|admin|copy|server)'),
				message: `${LAYERS}: the contract is the bottom layer and imports nothing above it.`
			}
		]
	},
	{
		// Server code outside realtime/ reads the room through one facade, types too; `../realtime` itself passes.
		name: 'realtime',
		files: ['src/lib/server/**', 'src/routes/**/*.ts'],
		ignores: ['src/lib/server/realtime/**'],
		still: [
			// tv-snapshot.ts: Playwright imports it under Node, and the facade reaches bun:sqlite via op-store -> db/index.
			'src/lib/server/tv/tv-snapshot.ts',
			// The composition root: these wire realtime's internals together, and nothing else may.
			'src/lib/server/compose.ts',
			'src/lib/server/app-wiring.ts',
			'src/lib/server/app-type.ts'
		],
		patterns: [
			{
				regex: '^(\\$lib/server/|\\./|(\\.\\./)+(server/)?|.*/lib/server/)realtime/',
				message: `${LAYERS}: outside realtime/, import the room from the realtime facade (realtime/index.ts).`
			}
		]
	},
	{
		// Repositories are the only code that touches the database's tables. Its own rule id, as the next one's: on the
		// same files as `realtime`, a shared id would replace that layer's options.
		name: 'persistence',
		rule: 'persistence',
		files: ['src/lib/server/**', 'src/routes/**/*.ts'],
		ignores: ['src/lib/server/**/*repository.ts', 'src/lib/server/db/**'],
		patterns: [
			{
				regex: '(^drizzle-orm|(^|/)db/schema)$',
				message: `${LAYERS}: only a repository reads the schema or drizzle-orm; call the repository.`
			}
		]
	},
	{
		// Another domain's repository is reached by type only (the instance is injected); its values live outside it.
		// `./repository` in the same folder passes, as do repositories calling each other's db helpers.
		name: 'repositories',
		rule: 'repositories',
		files: ['src/lib/server/**', 'src/routes/**/*.ts'],
		ignores: ['src/lib/server/**/*repository.ts'],
		still: [
			// The composition root, which builds every repository.
			'src/lib/server/compose.ts',
			// Builds its own KeySessions until #6025 has compose.ts build it.
			'src/lib/server/host-key.ts'
		],
		patterns: [
			{
				regex: '^(\\$lib/server/|\\./[a-z-]+/|(\\.\\./)+)([a-z-]+/)*[a-z-]*repository$',
				allowTypeImports: true,
				message: `${LAYERS}: another domain's repository is reached by type only; import its values from their own module.`
			}
		]
	}
];
const layerBlock = (level, { name, rule = 'imports', files, ignores = [], patterns }, still = []) => ({
	name: `layers/${name}`,
	files,
	ignores: [...ignores, ...still],
	plugins: { 'encore-layers': layerPlugin },
	rules: { [`encore-layers/${rule}`]: [level, { patterns }] }
});
/** The layer blocks alone, in warn mode, for `structure:count`. */
export const layerRules = LAYER_RULES.map((l) => layerBlock('warn', l));

export const surfaceRules = [
	{
		files: ['src/lib/tv/**', 'src/routes/tv/**'],
		ignores: NOT_SERVER,
		rules: { 'no-restricted-imports': ['error', TV_IMPORTS] }
	},
	{
		files: ['src/lib/client/**', 'src/routes/(client)/**', 'src/routes/(moment)/**'],
		rules: { 'no-restricted-imports': ['error', CLIENT_IMPORTS] }
	},
	{ files: ['src/lib/admin/**', 'src/routes/admin/**'], rules: { 'no-restricted-imports': ['error', ADMIN_IMPORTS] } },
	{ files: ['src/lib/party/**'], rules: { 'no-restricted-imports': ['error', PARTY_IMPORTS] } },
	{
		files: ['src/lib/server/ws/**', 'src/lib/server/realtime/**'],
		ignores: ['src/lib/server/ws/admin.ts'],
		rules: { 'no-restricted-imports': ['error', ROOM_SOCKET_IMPORTS] }
	},
	{ files: ['src/lib/server/public-origin.ts'], rules: { 'no-restricted-imports': ['error', PUBLIC_ORIGIN_IMPORTS] } },
	{ files: ['src/routes/+error.svelte'], rules: { 'no-restricted-imports': ['error', ERROR_PAGE_IMPORTS] } },
	{
		files: ['src/lib/tv/**', 'src/routes/tv/**'],
		ignores: ['src/lib/tv/frame.ts', ...NOT_SERVER],
		rules: {
			'no-restricted-globals': ['error', ...TV_GLOBALS],
			'no-restricted-properties': ['error', ...TV_PROPERTIES]
		}
	},
	{
		files: ['src/lib/tv/**', 'src/routes/tv/**'],
		ignores: NOT_SERVER,
		plugins: { 'encore-tv': { rules: { 'no-transitions': noTvTransitions } } },
		rules: { 'encore-tv/no-transitions': 'error' }
	},
	{
		files: ['src/lib/{client,admin,tv,components/enc}/**/*.svelte', 'src/routes/admin/sign-in/**/*.svelte'],
		ignores: TV_LEGACY_COPY,
		plugins: { encore: { rules: { 'no-literal-ui-strings': noLiteralUiStrings } } },
		rules: { 'encore/no-literal-ui-strings': 'error' }
	},
	{
		files: ['src/lib/{client,admin,tv,components/enc}/**/*.svelte', 'src/routes/admin/sign-in/**/*.svelte'],
		plugins: { 'encore-c8': { rules: { 'enc-button-props': encButtonProps } } },
		rules: { 'encore-c8/enc-button-props': 'error' }
	},
	...LAYER_RULES.map((l) => layerBlock('error', l, l.still))
];
