// CLAIM 13: the error page draws its one action without the Button (it loads on every route), so its classes are
// written out in error-action.ts. They must stay what `<Button variant="primary" size="action" block>` renders.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tv } from 'tailwind-variants';
import { cn } from '$lib/utils';
import { ERROR_ACTION_CLASS } from '$lib/client/moment/error-action';
import { repoRoot } from '$test';

test("the error page's action has exactly the Button's primary action block classes", () => {
	const src = readFileSync(join(repoRoot, 'src/lib/components/ui/button/button.svelte'), 'utf8');
	const def = /export const encButtonVariants = (tv\(\{[\s\S]*?\n\t\}\));/.exec(src)?.[1];
	expect(def, 'encButtonVariants in button.svelte').toBeDefined();
	const encButtonVariants = new Function('tv', `return ${def}`)(tv) as (o: object) => string;
	expect(ERROR_ACTION_CLASS).toBe(cn(encButtonVariants({ variant: 'primary', size: 'action', block: true })));
});

test('the root error page imports neither the phone catalogue nor the Button', () => {
	const page = readFileSync(join(repoRoot, 'src/routes/+error.svelte'), 'utf8');
	expect(page).not.toMatch(/from '\$lib\/copy'/);
	expect(page).not.toMatch(/components\/ui\/button/);
});
