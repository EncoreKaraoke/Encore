// LOCAL (#5599, not for CI): heap snapshots of two phones after a forced GC, before and after HEAP_ROUNDS more rounds
// of retained-nodes.spec's own turns, so a diff can name what keeps the detached nodes. Skips unless HEAP_ROUNDS is set.
// Its own `heap` project, outside the probe shards (#5626): `HEAP_ROUNDS=20 bun run pw --project=heap`.
import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../world/fixtures';
import { queueReady, readySong } from '../world/actors';
import { startFakeWorker } from '../world/workers';

test.skip(!process.env.HEAP_ROUNDS, 'local heap diff: set HEAP_ROUNDS to run it');
const ROUNDS = Number(process.env.HEAP_ROUNDS ?? 20);

/** A forced GC, the Nodes count, then a full heap snapshot written to `file`. */
async function snapshot(page: Page, file: string): Promise<number> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('HeapProfiler.enable');
	await cdp.send('HeapProfiler.collectGarbage');
	await cdp.send('HeapProfiler.collectGarbage');
	await cdp.send('Performance.enable');
	const { metrics } = await cdp.send('Performance.getMetrics');
	const chunks: string[] = [];
	cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => chunks.push(e.chunk));
	await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
	writeFileSync(file, chunks.join(''));
	await cdp.detach();
	// <head>'s child nodes by kind: a mount that adds and never removes shows up here, not in querySelectorAll('*').
	const head = await page.evaluate(() => {
		const k: Record<string, number> = {};
		for (const n of document.head.childNodes) {
			const key =
				n.nodeType === 1 ? (n as Element).outerHTML.slice(0, 70) : `#${n.nodeName}:${JSON.stringify(n.textContent)}`;
			k[key] = (k[key] ?? 0) + 1;
		}
		return k;
	});
	console.log(`HEAD ${file.split('/').pop()} ${JSON.stringify(head)}`);
	return metrics.find((m) => m.name === 'Nodes')?.value ?? NaN;
}

const after = (phone: Page) => expect(phone.locator('[data-turn-screen="after"]')).toBeVisible({ timeout: 60_000 });

async function round(bo: Page, ana: Page, k: number): Promise<void> {
	await queueReady(bo, 'bohemian');
	await bo.waitForURL((u) => u.pathname === '/turn', { timeout: 30_000 });
	await queueReady(ana, k % 2 ? 'caroline' : 'livin');
	await after(bo);
	await ana.waitForURL((u) => u.pathname === '/turn', { timeout: 30_000 });
	await after(ana);
}

test('heap snapshots across own turns', async ({ world }) => {
	test.setTimeout((ROUNDS + 10) * 60_000);
	await startFakeWorker(world);
	await world.openTv();
	const ana = await world.openPhone('Ana');
	const bo = await world.openPhone('Bo');
	for (const s of ['bohemian', 'caroline', 'livin']) await readySong(world, ana, s);
	for (let k = 0; k < 3; k++) await round(bo, ana, k);
	const out = (n: string) => test.info().outputPath(n);
	const a0 = await snapshot(ana, out('ana-a.heapsnapshot'));
	const b0 = await snapshot(bo, out('bo-a.heapsnapshot'));
	for (let k = 3; k < 3 + ROUNDS; k++) await round(bo, ana, k);
	const a1 = await snapshot(ana, out('ana-b.heapsnapshot'));
	const b1 = await snapshot(bo, out('bo-b.heapsnapshot'));
	console.log(`HEAP ${JSON.stringify({ rounds: ROUNDS, ana: [a0, a1], bo: [b0, b1], dir: out('') })}`);
});
