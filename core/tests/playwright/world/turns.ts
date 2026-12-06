// A phone with a turn still waiting: the guarded /turn renders only for one (AR-31). Someone else's turn goes first, so
// this one stays queued past the 8 s fixture song.
import { readySong, queueReady } from './actors';
import { startFakeWorker } from './workers';
import type { Page } from '@playwright/test';
import type { World } from './fixtures';

export async function withTurn(
	world: World,
	name: string
): Promise<{ page: Page; first: Page; worker: { stop(): Promise<void> } }> {
	const worker = await startFakeWorker(world);
	const first = await world.openPhone('Zed');
	await readySong(world, first, 'caroline');
	await queueReady(first, 'caroline');
	const page = await world.openPhone(name);
	await queueReady(page, 'caroline');
	return { page, first, worker };
}
