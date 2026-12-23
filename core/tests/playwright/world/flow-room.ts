// The behaviour suites' room (05 §4.3, QA-10): a guest phone, a host phone and a TV on one core, each on its own
// context, loaded with a party.js moment through the dev fixture door (D-32), and `expectScreen()` for the screen a
// flow diagram names. The core needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
import type { Page } from '@playwright/test';
import type { RoomSnapshot } from '$lib/contract/state';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { test as worldTest, expect } from './fixtures';
import { serveAudio, tone } from './audio';

const STAGE_WAV = tone();

/** One surface: its page, and the fixture room its socket holds. */
export interface Surface {
	page: Page;
	/** A TV's is its own `TvSnapshot` of the room (#2587). */
	room(): RoomSnapshot | null;
	/** Runs `go` (a navigation) and waits until the page's new socket is sent its first room. */
	connected(go: () => Promise<unknown>): Promise<void>;
}

export interface FlowRoom {
	/** Joins two phones (the second made host) and seats the TV, opens each at its path with `?at=`, then loads the
	 *  moment once more so every socket holds it, and waits until each has. */
	open(
		at: Moment,
		paths: { guest: string; host: string; tv: string }
	): Promise<Record<'guest' | 'host' | 'tv', Surface>>;
	/** `POST /api/dev/fixture`: the moment on every open socket, waited for on each surface. */
	load(at: Moment, state?: string, overrides?: Record<string, string>): Promise<void>;
}

type Frame = { t?: string; epoch?: string; rev?: number; room?: RoomSnapshot };

/** Records each snapshot frame the page's sockets are sent; `room()` is the fixture's, told apart by its epoch. */
function watch(page: Page) {
	const frames: Frame[] = [];
	const s = {
		page,
		epoch: undefined as string | undefined,
		got: (epoch: string, rev: number) => frames.some((f) => f.epoch === epoch && f.rev === rev),
		// shortcut: the fixture's last frame, told apart by its epoch; read the page itself once the screens read the
		// store.
		room: () => frames.findLast((f) => f.epoch === s.epoch)?.room ?? null,
		/** Forget what earlier pages heard, then wait for this page's socket to be sent its first room. */
		connected: async (go: () => Promise<unknown>) => {
			frames.length = 0;
			await go();
			await expect.poll(() => frames.length, { message: `${page.url()} opened its socket` }).toBeGreaterThan(0);
		}
	};
	page.on('websocket', (ws) => {
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{')) return;
			const f = JSON.parse(payload) as Frame;
			if (f.t === 'snapshot') frames.push(f);
		});
	});
	return s;
}

export const test = worldTest.extend<{ room: FlowRoom }>({
	// A spec that needs more env spreads these into its own `test.use({ coreEnv })`.
	coreEnv: { ENCORE_FIXTURES: '1' },
	room: async ({ world, browser }, use) => {
		const surfaces: ReturnType<typeof watch>[] = [];
		// The TV opens once, straight at its `?at=` path: world.openTv() lands on /tv first, and the seat's second
		// socket is not on the room's topic in time for the load.
		const tvContext = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
		await tvContext.addCookies([world.tvCookie]);
		// The fixture's stage song (FIXTURE_STAGE_AUDIO), which nothing serves, is a tone, as tv-room's: unserved, T-04's
		// player stalls and its header says Catching up where Then would be (#6054).
		await tvContext.route('**/media/fixture/stage.wav', (r) => serveAudio(r, STAGE_WAV));
		const load: FlowRoom['load'] = async (at, state, overrides) => {
			const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: world.baseURL },
				body: JSON.stringify({ at, state, overrides })
			});
			expect(
				res.status,
				`POST /api/dev/fixture ${at}: a 404 means the build has no fixture door; build with ENCORE_FIXTURES=1\n\n${world.core.log()}`
			).toBe(200);
			const { rev, data } = (await res.json()) as { rev: number; data: { epoch: string } };
			for (const s of surfaces) {
				s.epoch = data.epoch;
				await expect.poll(() => s.got(data.epoch, rev), { message: `${s.page.url()} got the ${at} room` }).toBe(true);
			}
		};
		await use({
			load,
			open: async (at, paths) => {
				const guest = await world.openPhone('Sam');
				const host = await world.openPhone('Alex');
				await world.becomeHost(host);
				const out = { guest: watch(guest), host: watch(host), tv: watch(await tvContext.newPage()) };
				for (const [name, s] of Object.entries(out)) {
					const path = paths[name as keyof typeof paths];
					const sep = path.includes('?') ? '&' : '?';
					await s.connected(() => s.page.goto(`${path}${sep}at=${at}${name === 'tv' ? `&room=${world.code}` : ''}`));
					surfaces.push(s);
				}
				await load(at);
				return out;
			}
		});
		await tvContext.close().catch(() => {});
	}
});

/** Resolves with the room in the first snapshot the page's next socket is sent. Call it before the navigation that
 *  opens the socket: it listens from the moment the socket opens, so a snapshot sent at once is not missed. */
export function firstSnapshot(page: Page, timeout = 10_000): Promise<RoomSnapshot> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`${page.url()}: no snapshot in ${timeout} ms`)), timeout);
		page.once('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (typeof payload !== 'string' || !payload.includes('"t":"snapshot"')) return;
				clearTimeout(timer);
				resolve((JSON.parse(payload) as Frame).room!);
			})
		);
	});
}

// shortcut: until each screen's switch PR gives its root `data-screen="<id>"`, these ids resolve to today's
// stand-ins (DL-BLD-58); delete an entry when its screen lands.
const STAND_INS: Record<string, string> = {
	'A-04': '[data-region="admin-sign-in"]',
	// C-24 has two surfaces: the plate on a locked settings page, and the popup a locked control (Skip) opens.
	'C-24': '[data-region="lock-plate"], [data-region="locked"]',
	'G-05': '[data-region="discover"]',
	'G-06': '[data-region="search"]',
	'G-07': '[data-region="browse"]',
	'G-08': '[data-region="crate"]',
	'G-09': '[data-region="crates"]',
	'G-10': '[data-region="song-sheet"]',
	// T-06 is never a screen (screen-of.ts): it is the band over whichever is up.
	'T-06': '[data-region="band"]',
	'G-11': '[data-region="surprise"]',
	'G-17': '[role="alertdialog"]:has-text("Delete")',
	// The Now bar's dock, on (client) pages and /turn.
	'G-18': '[data-region="nowbar"]',
	// App navigation is the tab bar under the Now bar pill (#4467); Key and guide is a sheet over the turn, and the
	// three exits are You's S-06 confirms.
	'G-19': '[data-region="nav"]',
	'G-26': '[data-region="sound-sheet"]',
	'G-37': '[data-region="confirm"]',
	// The line is a part of the drawer, not a screen root; H-06 is the same part with room controls on.
	'G-20': '[data-region="line"]',
	'H-06': '[data-region="line"]',
	// A row's ⋯ menu.
	'G-21': '[role="menu"]',
	// The drawer's song card holds G-27: the reactions for a guest, the ripple for the singer.
	'G-27': '[data-region="song-card"]',
	'G-28': '[data-region="duet-sheet"], [data-region="duet-invite"]',
	// Flows 14 and 15 (#2156): H-10 is a sheet over /room (and Discover's crate shelf), not a page.
	'H-10': '[data-region="feature-sheet"]',
	// Failure paths (ENC-QA-023): /turn's failed screen, S-10 over a (client) page, and the parts #3298 names too.
	'G-25': '[data-turn-screen="failed"]',
	'S-10': '[data-region="cantmake"]',
	// Shared states that are parts over another screen's page (#4471): the banner, the skeletons, the confirm.
	'S-01': '[data-region="conn-banner"]',
	'S-04': '[data-skeleton]',
	'S-05': '[data-region="toast"][data-kind="undo"]',
	'S-06': '[data-region="confirm"]',
	'H-04': '[data-screen="C-01"] [data-region="checks"]',
	'A-06': '[data-region="admin-page"]:has(h1:text-is("Admin home"))',
	// Flows 09 to 11 (ENC-QA-014). Room settings' first run (its next step), the drawer's room controls, and the host
	// sheets are parts, not screen roots (H-04 and A-06 are above).
	'H-03': '[data-screen="C-01"] [data-region="next-step"]',
	'H-05': '[data-region="song-card"]',
	'C-22': '[data-region="take-host"]',
	'C-25': '[data-region="become-host"]',
	// The admin pages have no screen ids yet: the key help by region, the rest by their heading.
	'A-05': '[data-region="admin-key-help"]',
	'A-08': '[data-region="admin-page"]:has(:text("Test this worker"))',
	'A-09': '[data-region="admin-page"]:has(h1:text-is("Model profile"))',
	'A-14': '[data-region="admin-page"]:has(h1:text-is("Network and joining"))',
	'A-10': '[role="dialog"]:has-text("A 20-second sample")',
	'A-19': '[data-region="admin-page"]:has(h1:text-is("Rooms"))',
	'A-25': '[data-region="admin-page"]:has(h1:text-is("TV extras"))',
	// A line row's ⋯ menu with Play next, or the deep link's row sheet (`/line?row=`).
	'H-07': '[role="menu"]:has([role="menuitem"]:text-is("Play next")), [data-region="row-sheet"]',
	'H-09': '[role="alertdialog"]:has-text("End the night for everyone?")',
	'A-07': '[data-region="admin-page"]:has(h1:text-is("Workers"))',
	'A-11': '[data-region="admin-page"]:has(h1:text-is("Library"))',
	'A-12': '[data-region="admin-page"]:has(:text-is("Make it again"))',
	'A-13': '[data-region="admin-page"]:has(h1:text-is("Storage"))',
	'A-15': '[data-region="admin-page"]:has(h1:text-is("Sources"))',
	'A-16': '[data-region="admin-page"]:has(h1:text-is("Song-making rules"))',
	'A-17': '[data-region="admin-page"]:has(h1:text-is("Accounts"))',
	// A-18 is headed with the person's name, and A-24 with the song's: each by a part only it has.
	'A-18': '[data-region="admin-page"]:has(a[href="/admin/accounts"]):has([role="switch"])',
	'A-20': '[data-region="admin-page"]:has(h1:text-is("Admin access"))',
	'A-23': '[data-region="admin-page"]:has(h1:text-is("Processing metrics"))',
	'A-24': '[data-region="admin-page"]:has(:text-is("Fix this song"))',
	// The phase prompt is a toast with its Not yet, on the asked phone.
	'H-08': '[data-region="toast"][data-kind="action"]:has-text("in 1 min")'
};

/** The screen a flow diagram names, by its id (G-xx, H-xx, S-xx, T-xx). */
export const screenOf = (page: Page, id: string) => page.locator(STAND_INS[id] ?? `[data-screen="${id}"]`).first();

/** Asserts it, and names it on the test (`flow-screen`) for the coverage report, scripts/screen-coverage.mjs. */
export async function expectScreen(page: Page, id: string): Promise<void> {
	await expect(screenOf(page, id), `${page.url()} shows ${id}`).toBeVisible();
	test.info().annotations.push({ type: 'flow-screen', description: id });
}

export { expect };
