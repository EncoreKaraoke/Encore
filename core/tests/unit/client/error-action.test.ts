// CLAIM 13: the error page draws its one action without the Button (it loads on every route), so its classes are
// written out in error-action.ts. That they match the Button's is checked by rendering it: enc-button.test.ts.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '$test';

test('the root error page imports neither the phone catalogue nor the Button', () => {
	const page = readFileSync(join(repoRoot, 'src/routes/+error.svelte'), 'utf8');
	expect(page).not.toMatch(/from '\$lib\/copy'/);
	expect(page).not.toMatch(/components\/ui\/button/);
});
