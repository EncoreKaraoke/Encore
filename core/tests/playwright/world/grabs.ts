// Up for grabs (proposal 42) needs a box with made songs and a past party's plays. Shared by the probe and the lobby
// shot spec. A spec using `seedGrabs` sets `coreEnv: { ENCORE_EPHEMERAL: '0' }`, so the plays written while core is
// down are there when it boots again.
import type { Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { World } from './fixtures';
import { seedMadeLibrary } from './seed';

const DAY = 86_400_000;
const ARTISTS = ['Queen', 'ABBA', 'Toto', 'Journey', 'Heart', 'Blondie', 'Prince'];
const id = (i: number) => `01MADE${String(i).padStart(8, '0')}`;

/** The lobby's Up for grabs row. */
export const GRABS = '[data-testid="up-for-grabs"]';

/** Seven made songs (Song 6 is not ready) and the plays a past party left: Song 6 the most played, Song 0 next but
 *  sung tonight too, then Songs 1, 2, 3 and 4. So the row must read Song 1, Song 2, Song 3. */
export async function seedGrabs(world: World): Promise<void> {
	await world.core.restart(() => {
		// `known`: titles and artists a lookup confirmed. A guessed one shows the raw upload name and no artist (a miss,
		// never a lie), which leaves "one per artist" nothing to check (#2636).
		seedMadeLibrary(world.mediaDir, 7, { artist: (i) => ARTISTS[i]!, unready: [6], known: true });
		const db = new DatabaseSync(join(world.core.dataDir, 'encore.sqlite'));
		const add = db.prepare('INSERT INTO plays (id, media_id, entry_id, at) VALUES (?, ?, ?, ?)');
		let n = 0;
		const played = (song: number, times: number, ago: number) => {
			for (let k = 0; k < times; k++, n++) add.run(`seedplay${n}`, id(song), `seedentry${n}`, Date.now() - ago - k);
		};
		played(6, 9, 3 * DAY);
		played(0, 5, 3 * DAY);
		played(0, 1, 3_600_000);
		played(1, 4, 3 * DAY);
		played(2, 3, 3 * DAY);
		played(3, 2, 3 * DAY);
		played(4, 1, 3 * DAY);
		db.close();
	});
}

/** The `queue:sync` a fresh socket from this page is sent, as the TV's hello reply is built. */
export function helloSync(page: Page) {
	return page.evaluate(
		() =>
			new Promise<{ entries: { id: string; status: string }[]; upForGrabs?: unknown[] }>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onerror = () => reject(new Error('the probe socket would not open'));
				ws.onmessage = (e: MessageEvent<string>) => {
					const f = JSON.parse(e.data);
					for (const m of (f.t === 'snapshot' || f.t === 'delta' ? (f.legacy ?? []) : f.t ? [] : [f]) as {
						type: string;
					}[]) {
						if (m.type !== 'queue:sync') continue;
						ws.close();
						resolve(m as never);
						return;
					}
				};
			})
	);
}

/** Remove every turn still queued, as the Queue tab's remove does. */
export async function clearQueue(page: Page): Promise<void> {
	const { entries } = await helloSync(page);
	await page.evaluate(
		async (ids) => {
			const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
			await new Promise((r) => (ws.onopen = r));
			for (const id of ids)
				ws.send(
					JSON.stringify({
						type: 'queue:command',
						command: { clientOpId: `grabs-${id}`, op: { op: 'line.remove', id } }
					})
				);
		},
		entries.filter((e) => e.status !== 'done').map((e) => e.id)
	);
}
