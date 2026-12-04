// The one visual comparison the parity pairs make (QA-04): the prototype's screenshot from this same run is written
// as the expected file, and the app's must match it within `maxDiffPixelRatio`. Its own file, not harness.ts:
// harness.ts is also loaded by `bun test`, and this needs Playwright's runtime `expect`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, type TestInfo } from '@playwright/test';

export function matchShot(info: TestInfo, name: string, expected: Buffer, actual: Buffer, maxDiffPixelRatio: number) {
	const path = info.snapshotPath(name);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, expected);
	expect(actual).toMatchSnapshot(name, { maxDiffPixelRatio, threshold: 0.1 });
}
