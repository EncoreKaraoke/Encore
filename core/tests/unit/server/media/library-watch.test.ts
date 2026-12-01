// Proposal 33, PR 5: new files in the library folder are found without a restart. One scan at a time, and a
// debounced watch that survives the folder going missing.
import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serialScan, watchLibrary } from '$lib/server/media/library-watch';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a scan asked for during a scan runs once more after it, never alongside it', async () => {
	let running = 0;
	let most = 0;
	let runs = 0;
	const scan = serialScan(async () => {
		running++;
		most = Math.max(most, running);
		runs++;
		await wait(20);
		running--;
	});
	const first = scan();
	const second = scan();
	const third = scan();
	await Promise.all([first, second, third]);
	expect(most).toBe(1);
	expect(runs).toBe(2);
	await scan();
	expect(runs).toBe(3);
});

test('a burst of new files is one change, once the folder is quiet', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-lib-'));
	let changes = 0;
	const stop = watchLibrary(dir, () => changes++, 50, 50);
	try {
		await wait(20);
		for (const f of ['a.wav', 'b.wav', 'c.wav']) writeFileSync(join(dir, f), 'x');
		await wait(300);
		expect(changes).toBe(1);
	} finally {
		stop();
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a folder that is missing, or goes away, is watched again once it is back', async () => {
	const root = mkdtempSync(join(tmpdir(), 'encore-lib-'));
	const dir = join(root, 'library');
	let changes = 0;
	const stop = watchLibrary(dir, () => changes++, 30, 40);
	try {
		await wait(100);
		expect(changes).toBe(0);
		mkdirSync(dir);
		await wait(200);
		// Its arrival is a change: it may already hold files.
		expect(changes).toBe(1);

		rmSync(dir, { recursive: true, force: true });
		await wait(150);
		mkdirSync(dir);
		await wait(250);
		writeFileSync(join(dir, 'late.wav'), 'x');
		await wait(250);
		expect(changes).toBeGreaterThanOrEqual(2);
	} finally {
		stop();
		rmSync(root, { recursive: true, force: true });
	}
});

test('stop leaves nothing running', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-lib-'));
	let changes = 0;
	const stop = watchLibrary(dir, () => changes++, 30, 30);
	stop();
	writeFileSync(join(dir, 'a.wav'), 'x');
	await wait(150);
	expect(changes).toBe(0);
	rmSync(dir, { recursive: true, force: true });
});
