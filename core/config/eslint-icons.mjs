// DS-20: the full `@lucide/svelte` barrel never appears; import one icon from `@lucide/svelte/icons/<name>`.
// `no-restricted-syntax`, not `no-restricted-imports`: flat config keeps only the last block's options per rule, so a
// repo-wide `no-restricted-imports` here would replace the per-surface lists in eslint-surfaces.mjs.
const BARREL = "[source.value='@lucide/svelte']";
const message = 'DS-20: import one icon from @lucide/svelte/icons/<name>, not the @lucide/svelte barrel.';

const barrel = ['ImportDeclaration', 'ImportExpression', 'ExportNamedDeclaration', 'ExportAllDeclaration'].map(
	(node) => ({
		selector: `${node}${BARREL}`,
		message
	})
);

// #1309, #2305: the phone loads its Toaster only when `$lib/ui/toast` says a toast is wanted, from the chunk EncToaster
// fetches by URL. A `toast` straight from 'svelte-sonner' pushes into a store no Toaster shows, and a value import of
// the toaster puts it back on every tab. Type-only imports are fine. In the same rule as the barrel, for the same reason.
const valueImportOf = (from) => [
	`ImportDeclaration[importKind!='type'][source.value='${from}']`,
	`ImportExpression[source.value='${from}']`
];
const toast = [
	...valueImportOf('svelte-sonner').map((selector) => ({
		selector,
		message: "#1309: toast through $lib/ui/toast; only it imports 'svelte-sonner'."
	})),
	...valueImportOf('$lib/components/ui/sonner').map((selector) => ({
		selector,
		message: '#1309: the toaster loads lazily (EncToaster); never import it eagerly.'
	}))
];

const adminSessionImport = {
	// esquery's regex ends at the first `/`, so the path's slash is `\x2f`.
	selector: 'ImportExpression[source.value=/(^|\\x2f)(admin\\x2fsession|host-check)(\\.[jt]s)?$/]',
	message: 'API-07: only ws/admin.ts reads the admin session or the host check.'
};

export const iconRules = [
	{ rules: { 'no-restricted-syntax': ['error', ...barrel, ...toast] } },
	// The wrapper itself is the one importer of sonner's `toast`.
	{ files: ['src/lib/ui/toast.ts'], rules: { 'no-restricted-syntax': ['error', ...barrel] } },
	// API-07: `no-restricted-imports` (eslint-surfaces.mjs) sees only static imports, so a room socket or realtime
	// module's `import()` of the admin session or the host check is refused here, beside the barrel and toast entries.
	{
		files: ['src/lib/server/ws/**', 'src/lib/server/realtime/**'],
		ignores: ['src/lib/server/ws/admin.ts'],
		rules: { 'no-restricted-syntax': ['error', ...barrel, ...toast, adminSessionImport] }
	}
];
