// patches/svelte-sonner: the Toaster's color-scheme effect takes its MediaQueryList listener back as it unmounts, or
// every unmounted Toaster's DOM stays reachable from the media query (#5290).
// On a sonner bump, re-key the patch in package.json's `patchedDependencies`, or drop it if upstream returns the cleanup.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const toaster = readFileSync(join(import.meta.dir, '../../../node_modules/svelte-sonner/dist/Toaster.svelte'), 'utf8');

test("#5290: the installed Toaster removes its color-scheme listener in the effect's cleanup", () => {
	expect(toaster).toContain("return () => mediaQueryList.removeEventListener('change', changeHandler);");
	expect(toaster).toContain('return () => mediaQueryList.removeListener(changeHandler);');
});
