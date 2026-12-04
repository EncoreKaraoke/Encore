// DS-20: the full `@lucide/svelte` barrel never appears; import one icon from `@lucide/svelte/icons/<name>`.
// `no-restricted-syntax`, not `no-restricted-imports`: flat config keeps only the last block's options per rule, so a
// repo-wide `no-restricted-imports` here would replace the per-surface lists in eslint-surfaces.mjs.
const BARREL = "[source.value='@lucide/svelte']";
const message = 'DS-20: import one icon from @lucide/svelte/icons/<name>, not the @lucide/svelte barrel.';

export const iconRules = {
	rules: {
		'no-restricted-syntax': [
			'error',
			...['ImportDeclaration', 'ImportExpression', 'ExportNamedDeclaration', 'ExportAllDeclaration'].map((node) => ({
				selector: `${node}${BARREL}`,
				message
			}))
		]
	}
};
