// Surface split lint rules (AR-06, AR-36, TV-29). Kept apart from eslint.config.mjs so the unit test can lint
// against these exact blocks without the type-aware ones.

// Matches `$lib/<dir>`, a relative `../<dir>` and any `…/lib/<dir>`, with or without a deeper path.
const lib = (dir) => `^(\\$lib/|(\\.\\./)+|.*/lib/)${dir}(/|$)`;

const AR06 = 'AR-06: library code is split by surface';

const TV_IMPORTS = {
	paths: [
		{ name: 'svelte-sonner', message: `${AR06}; no toasts on /tv.` },
		{ name: 'qrcode', message: `${AR06}; the TV QR SVG is rendered on the server.` },
		{ name: '@lucide/svelte', message: `${AR06}; import one icon from @lucide/svelte/icons/<name>, not the barrel.` }
	],
	patterns: [
		{ regex: lib('(client|admin)'), message: `${AR06}; /tv must not import client or admin code.` },
		{
			regex: lib('components/ui/(dialog|alert-dialog|input-otp|toggle-group|chart|table|native-select|slider)'),
			message: `${AR06}; that UI primitive is not used on /tv.`
		},
		{ regex: lib('components/enc/sheet'), message: `${AR06}; sheets are not used on /tv.` },
		{ regex: lib('copy/en-admin'), message: 'AR-37a: admin copy is imported only by admin code.' }
	]
};

const CLIENT_IMPORTS = {
	patterns: [
		{ regex: lib('(admin|tv)'), message: `${AR06}; client code must not import admin or tv code.` },
		{ regex: lib('copy/en-admin'), message: 'AR-37a: admin copy is imported only by admin code.' }
	]
};

const ADMIN_IMPORTS = {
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
		{ regex: '^@lucide/svelte/', message: `${AR06}; src/lib/party is UI-free.` }
	]
};

const TV29 = 'TV-29: one rAF scheduler; register through onFrame() in $lib/tv/frame.ts.';
const TV_GLOBALS = ['requestAnimationFrame', 'setInterval'].map((name) => ({ name, message: TV29 }));
const TV_PROPERTIES = ['window', 'globalThis', 'self'].flatMap((object) =>
	['requestAnimationFrame', 'setInterval'].map((property) => ({ object, property, message: TV29 }))
);

// shortcut: today's TV still runs its own loops; each file leaves this list when the redesign replaces it.
const TV_LEGACY_LOOPS = [
	'src/lib/tv/LyricsOverlay.svelte',
	'src/lib/tv/TvPlayer.svelte',
	'src/lib/tv/TvTonight.svelte',
	'src/lib/tv/VisualizerStage.svelte',
	'src/routes/tv/+page.svelte'
];

// shortcut: today's TV components predate the copy catalogue; each leaves this list when its switch PR replaces it.
const TV_LEGACY_COPY = [
	'JoinBadge',
	'LyricsOverlay',
	'Reactions',
	'TvAttract',
	'TvAudioNotice',
	'TvBoard',
	'TvCopyChip',
	'TvIcon',
	'TvLobby',
	'TvNowBar',
	'TvPlayer',
	'TvProgress',
	'TvTakeover',
	'TvTonight',
	'TvWordsOnly',
	'VisualizerStage'
].map((name) => `src/lib/tv/${name}.svelte`);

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

// 02 C8 deviation (DL-BLD-03): new-screen code uses only the Encore button set, and C-BTN-02's disabled-with-reason.
const ENC_VARIANTS = ['primary', 'secondary', 'quiet', 'add', 'ok', 'danger'];
const ENC_SIZES = ['action', 'tall', 'tap', 'icon'];
const literalOf = (attr) => {
	if (attr.value.length === 1 && attr.value[0].type === 'SvelteLiteral') return attr.value[0].value;
	const expr = attr.value.length === 1 && attr.value[0].type === 'SvelteMustacheTag' ? attr.value[0].expression : null;
	return expr?.type === 'Literal' && typeof expr.value === 'string' ? expr.value : null;
};

const encButtonProps = {
	meta: {
		type: 'problem',
		docs: { description: '02 C8: new screens use the Encore button set, and a disabled button says why.' },
		schema: [],
		messages: {
			variant: '02 C8: Button variant "{{v}}" is the old set; new screens use {{allowed}}.',
			size: '02 C8: Button size "{{v}}" is the old set; new screens use {{allowed}}.',
			reason: 'C-BTN-02: a disabled Button needs disabledReason, shown beside it.'
		}
	},
	create(context) {
		return {
			SvelteElement(node) {
				if (node.kind !== 'component' || node.name.type !== 'Identifier' || node.name.name !== 'Button') return;
				const attrs = node.startTag.attributes.filter((a) => a.key && a.type !== 'SvelteSpreadAttribute');
				const named = (k) => attrs.find((a) => a.key.name === k);
				for (const [key, allowed] of [
					['variant', ENC_VARIANTS],
					['size', ENC_SIZES]
				]) {
					const attr = named(key);
					const v = attr && attr.type === 'SvelteAttribute' ? literalOf(attr) : null;
					if (v !== null && !allowed.includes(v))
						context.report({ node: attr, messageId: key, data: { v, allowed: allowed.join('|') } });
				}
				const disabled = named('disabled');
				const value = disabled?.type === 'SvelteAttribute' ? disabled.value : [];
				const isFalse = value.length === 1 && value[0].expression?.type === 'Literal' && value[0].expression.value === false;
				const off = disabled && !isFalse;
				if (off && !named('disabledReason')) context.report({ node: disabled, messageId: 'reason' });
			}
		};
	}
};

const NOT_SERVER = ['**/*.server.ts'];

export const surfaceRules = [
	{
		files: ['src/lib/tv/**', 'src/routes/tv/**'],
		ignores: NOT_SERVER,
		rules: { 'no-restricted-imports': ['error', TV_IMPORTS] }
	},
	{ files: ['src/lib/client/**'], rules: { 'no-restricted-imports': ['error', CLIENT_IMPORTS] } },
	{ files: ['src/lib/admin/**'], rules: { 'no-restricted-imports': ['error', ADMIN_IMPORTS] } },
	{ files: ['src/lib/party/**'], rules: { 'no-restricted-imports': ['error', PARTY_IMPORTS] } },
	{
		files: ['src/lib/tv/**', 'src/routes/tv/**'],
		ignores: ['src/lib/tv/frame.ts', ...NOT_SERVER, ...TV_LEGACY_LOOPS],
		rules: {
			'no-restricted-globals': ['error', ...TV_GLOBALS],
			'no-restricted-properties': ['error', ...TV_PROPERTIES]
		}
	},
	{
		files: ['src/lib/{client,admin,tv,components/enc}/**/*.svelte'],
		ignores: TV_LEGACY_COPY,
		plugins: { encore: { rules: { 'no-literal-ui-strings': noLiteralUiStrings } } },
		rules: { 'encore/no-literal-ui-strings': 'warn' }
	},
	{
		// shortcut: no new route exists yet; each joins this list in the PR that creates it.
		files: ['src/lib/{client,admin,tv,components/enc}/**/*.svelte'],
		plugins: { 'encore-c8': { rules: { 'enc-button-props': encButtonProps } } },
		rules: { 'encore-c8/enc-button-props': 'error' }
	}
];
