// A phone with a turn still waiting: the guarded /turn renders only for one (AR-31). Someone else's turn goes first, so
// this one stays queued past the 8 s fixture song.
import { readySong, queueReady } from './actors';
import { startFakeWorker } from './workers';
import type { Page } from '@playwright/test';
import type { World } from './fixtures';

/** `waiting`: a second turn (Yu's) goes ahead too, so the caller is Waiting, not next. Next is On deck, which is the
 *  drawer's (`/now/deck`, G-23), so only Waiting keeps `/turn` a /turn screen. */
export async function withTurn(
	world: World,
	name: string,
	{ waiting = false }: { waiting?: boolean } = {}
): Promise<{ page: Page; first: Page; worker: { stop(): Promise<void> } }> {
	const worker = await startFakeWorker(world);
	const first = await world.openPhone('Zed');
	await readySong(world, first, 'caroline');
	await queueReady(first, 'caroline');
	if (waiting) await queueReady(await world.openPhone('Yu'), 'caroline');
	const page = await world.openPhone(name);
	await queueReady(page, 'caroline');
	return { page, first, worker };
}
