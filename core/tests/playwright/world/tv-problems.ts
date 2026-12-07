// screens/tv/PROBLEM-STATES §1: each row's state, opened on one new TV through the fixture loader, for the specs that
// hold them (tv-perf/problem-states.perf.ts) or turn an extra off on them (tv/problem-states-extra-off.spec.ts).
// problem-states.spec.ts checks each row's screen, copy and clearing; these only open them.
import type { Browser } from '@playwright/test';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { expect } from './fixtures';
import { mockBlocked, openTvRoom, type TvRoom } from './tv-room';

export interface ProblemRow {
	name: string;
	/** The screen the row shows once open. */
	screen: string;
	at: Moment;
	state?: string;
	overrides?: Record<string, string>;
	/** T-07: the page's sound stays blocked. */
	blocked?: boolean;
	/** The row's state is reached after open: the network dropped, or a second fixture load. */
	then?: (room: TvRoom) => Promise<void>;
	/** Offline: no socket, so the TV's extras guard is not armed (it reports over the socket) and no extra turns off. */
	offline?: boolean;
	/** A band or code that ends on its own within seconds (§1's timed rows): the screen changes while it is held. */
	timed?: boolean;
	/** The picture moves by itself while the words hold: T-14's words follow the main TV's clock, and Paused's sung
	 *  line repaints a level off now and then with no extra on at all (#3570). */
	moving?: boolean;
}

const offline = async (room: TvRoom) => room.ctx.setOffline(true);

/** §1's rows. "Slow network" (Catching up) is the stage's tag, the same box as Reconnecting's; its stall needs
 *  problem-states.spec's audio route, so it is held as Reconnecting. */
export const PROBLEM_ROWS: ProblemRow[] = [
	{ name: 'Box starting', screen: 'T-01', at: 'doors', state: 'T-01/waiting' },
	{ name: 'Code expired', screen: 'T-01', at: 'doors', state: 'T-01/expired', timed: true },
	{ name: 'Room full', screen: 'T-01', at: 'doors', state: 'T-01/full' },
	{ name: 'No worker', screen: 'T-02', at: 'packed', state: 'T-02', overrides: { maker: 'off' } },
	{ name: 'Box nearly full', screen: 'T-02', at: 'jo', state: 'T-02', overrides: { storage: 'low' } },
	{ name: "A song couldn't be made", screen: 'T-05', at: 'theo', state: 'T-05/error' },
	{ name: "A song couldn't play", screen: 'T-02', at: 'jo', state: 'T-06/failed', timed: true },
	// shortcut: `moving` while a paused stage repaints its sung line by itself (#3588); drop it once that is settled.
	{ name: 'Paused', screen: 'T-04', at: 'theo', state: 'paused', moving: true },
	{ name: 'Skipped', screen: 'T-02', at: 'jo', state: 'T-06/skipped', timed: true },
	{ name: 'Copy out of sync', screen: 'T-14', at: 'theo', overrides: { role: 'words', drift: '600' }, moving: true },
	{ name: 'Reconnecting, mid-song', screen: 'T-04', at: 'theo', state: 'T-04', then: offline, offline: true },
	{ name: "Can't reach the box", screen: 'T-16', at: 'jo', state: 'T-02', then: offline, offline: true },
	{ name: 'Screen taken out', screen: 'T-15', at: 'crowd8', overrides: { screen: 'removed' } },
	{
		name: 'Too many screens',
		screen: 'T-15',
		at: 'crowd8',
		overrides: { screen: 'removed' },
		then: async (room) => void (await room.load('crowd8', undefined, { screen: 'too-many' })),
		// Told, a too-many screen closes its own socket (D-28).
		offline: true
	},
	{ name: 'Sound blocked', screen: 'T-07', at: 'doors', blocked: true },
	{ name: 'No lyrics', screen: 'T-04', at: 'theo', state: 'T-04/nolyrics' }
];

/** The row's state on a new TV, its screen up. `extra` is merged into the fixture's overrides; `init` runs after the
 *  row's own (T-07's blocked sound). */
export async function openProblem(
	browser: Browser,
	baseURL: string,
	row: ProblemRow,
	o: { overrides?: Record<string, string>; init?: () => void; motion?: 'reduce' | 'no-preference' } = {}
): Promise<TvRoom> {
	const room = await openTvRoom(browser, baseURL, {
		at: row.at,
		state: row.state,
		overrides: { ...row.overrides, ...o.overrides },
		init: row.blocked ? mockBlocked : o.init,
		motion: o.motion
	});
	if (row.blocked && o.init) {
		// One init script per open: the second goes in now, and the reload runs both.
		await room.page.addInitScript(o.init);
		await room.page.reload();
	}
	await row.then?.(room);
	await expect(room.root).toHaveAttribute('data-screen', row.screen, { timeout: 8_000 });
	return room;
}
