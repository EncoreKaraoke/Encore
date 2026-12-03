// DS-04, DS-15 (ENC-FND-011): the built CSS is already lowered for Chrome 111, nesting included.
// Lowering a shipped file again must change nothing but vendor prefixes and the light-dark() polyfill's own
// variables, which do not survive a second pass unchanged.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { Features, transform } from 'lightningcss';
import { repoRoot } from '../../world/core';

const targets = { chrome: 111 << 16 };
const SYNTAX =
	Object.values(Features).reduce((a: number, b) => a | b, 0) & ~Features.VendorPrefixes & ~Features.LightDark;
const assets = join(repoRoot, 'build/client');

function unlowered(filename: string, code: Uint8Array): string[] {
	const kept = transform({ filename, code, minify: true, targets, exclude: SYNTAX }).code.toString();
	const lowered = transform({ filename, code, minify: true, targets }).code.toString();
	const text = new TextDecoder().decode(code);
	return [
		...(kept === lowered ? [] : ['syntax newer than Chrome 111']),
		// An escaped `\&` is part of a Tailwind class name, not a nesting selector.
		...(/(?<!\\)&/.test(text) ? ['nested &'] : []),
		...(text.includes('light-dark(') ? ['light-dark()'] : [])
	];
}

test('the check catches nesting', () => {
	expect(unlowered('x.css', new TextEncoder().encode('.a{color:red;&:hover{color:blue}}'))).not.toEqual([]);
});

test('every built CSS file is lowered for Chrome 111', () => {
	const files = readdirSync(assets, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));
	expect(files.length).toBeGreaterThan(0);
	const bad = files.flatMap((f) => unlowered(f, readFileSync(join(assets, f))).map((why) => `${f}: ${why}`));
	expect(bad).toEqual([]);
});
