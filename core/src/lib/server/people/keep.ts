// Keep me, the returning phone, sign out other phones and delete me. See docs/SERVER.md#kept-people.

import type { Cookies } from '@sveltejs/kit';
import type { KeptDeps, PeopleDeps, SessionsDeps } from './deps';
import { publicOriginIsHttps } from '../public-origin';
import type { StoredSinger } from '../singers/repository';
import type { Caller } from '../http/caller';
import type { KeptDevice, Person } from './repository';
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE_S, DEVICE_COOKIE_SECURE } from './device-cookie';

type Req = { request: Request; url: URL };

function cookieName({ request, url }: Req): string {
	return publicOriginIsHttps(request, url) ? DEVICE_COOKIE_SECURE : DEVICE_COOKIE;
}

/** The kept person on this phone, read only from the device cookie, never from the URL or body. A phone still on
 *  the token before a rotation (its response was lost, or another tab) is sent the current one again. */
export function readDevice(app: PeopleDeps, cookies: Pick<Cookies, 'get' | 'set'>, req: Req): KeptDevice | null {
	const device = app.people.byDevice(cookies.get(cookieName(req)), app.now());
	if (device?.viaGrace) setDeviceCookie(cookies, device.token, req);
	return device;
}

/** Rotate on a use of the current token; a grace use already holds the current one, so rotating again would
 *  strand the tab or response that has it. */
export function rotateDevice(app: PeopleDeps, cookies: Pick<Cookies, 'set'>, device: KeptDevice, req: Req): void {
	if (!device.viaGrace) setDeviceCookie(cookies, app.people.rotate(device.deviceId, device.token, app.now()), req);
}

/** The caller of a kept-only route: tonight's singer AND this phone's device, naming the same person (the caller's
 *  `person`, #1232). A copied session cookie without the device is no one here. */
export function keptCallerOf(c: Pick<Caller, 'session' | 'device' | 'person'>): {
	me: StoredSinger;
	device: KeptDevice;
} | null {
	// `person` first: it reads the session and the device both, as the cookie check did, so a grace token is re-sent.
	return c.person && c.session && c.device ? { me: c.session, device: c.device } : null;
}

export function setDeviceCookie(cookies: Pick<Cookies, 'set'>, token: string, req: Req): void {
	const secure = publicOriginIsHttps(req.request, req.url);
	cookies.set(cookieName(req), token, {
		path: '/',
		httpOnly: true,
		// Lax, not Strict: the QR opens Encore from the camera, a cross-site navigation that must still carry it.
		sameSite: 'lax',
		secure,
		maxAge: DEVICE_COOKIE_MAX_AGE_S
	});
}

export function clearDeviceCookie(cookies: Pick<Cookies, 'delete'>, req: Req): void {
	cookies.delete(cookieName(req), { path: '/', secure: publicOriginIsHttps(req.request, req.url) });
}

/** What the You tab offers this singer: Keep at any time (D-34 dropped "sing a song first"), never on a phone kept
 *  for someone else. */
export function keepState(singer: StoredSinger, device: KeptDevice | null, app: PeopleDeps) {
	const kept = device !== null && singer.personId === device.person.id;
	return {
		kept,
		canKeep: !kept && device === null && singer.personId === null,
		otherPhones: kept ? app.people.otherDeviceCount(device.person.id, device.deviceId) : 0
	};
}

/** Keep tonight's singer: a new person, a new device token and a fresh singer token. Every row tonight's singer has
 *  so far is stamped with the person, so Delete me's one delete takes it. The caller checks `canKeep`. */
export function keepSinger(
	app: KeptDeps,
	singer: StoredSinger
): { person: Person; deviceToken: string; singerToken: string } {
	const { person, token } = app.people.create(singer.displayName, singer.slot, app.now());
	const singerToken = app.singers.linkPerson(singer.id, person.id);
	app.nights.linkPerson(singer.id, person.id, app.now());
	app.playlists.linkPerson(singer.id, person.id);
	app.searchLog.linkPerson(singer.id, person.id);
	app.lyricsReports.linkPerson(singer.id, person.id);
	return { person, deviceToken: token, singerToken };
}

/** End every other night of this person that is still signed in, so a lost phone stops acting as them. Its name
 *  is freed once it holds no queued or playing turn, so nobody else can take the name a turn is waiting under. */
export function endOtherSessions(app: SessionsDeps, personId: string, exceptSingerId: string): void {
	endSessions(app, app.singers.byPerson(personId), exceptSingerId);
}

function endSessions(app: SessionsDeps, theirs: StoredSinger[], exceptSingerId: string): void {
	for (const s of theirs) {
		if (s.id === exceptSingerId) continue;
		app.singers.endSession(s.id);
		app.presence.endSession(s.id, app.now());
		app.outbox.releaseSinger(s.id);
	}
}

/** Every other device goes, and this one gets a new token, since a copy of its cookie is the same row. */
export function signOutOtherPhones(app: PeopleDeps & SessionsDeps, device: KeptDevice, singerId: string): void {
	app.people.signOutOthers(device.person.id, device.deviceId);
	endOtherSessions(app, device.person.id, singerId);
}

/** The admin's Sign out phones (A-18, #2547): every phone the person is kept on is signed out and its room session
 *  ends; the account, its login, nights and playlists stay. Answers how many phones that was. A person with no login
 *  and no phone left can't come back, so the next daily prune forgets them, as it does any idle person. */
export function signOutPhones(app: PeopleDeps & SessionsDeps, personId: string): number {
	const n = app.people.devicesOf(personId).length;
	app.people.signOutOthers(personId, '');
	endOtherSessions(app, personId, '');
	return n;
}

export const PERSON_PRUNE_EVERY_MS = 86_400_000;

/** Delete every person whose phones have all gone idle; they can never come back. */
export function pruneIdlePeople(app: KeptDeps): void {
	for (const personId of app.people.pruneIdle(app.now())) forgetPerson(app, personId);
}

/** For a periodic tick: the prune at most once a day, the first a day after `since` (boot runs its own). */
export function dailyPersonPrune(app: KeptDeps, since: number): () => void {
	let last = since;
	return () => {
		if (app.now() - last < PERSON_PRUNE_EVERY_MS) return;
		last = app.now();
		pruneIdlePeople(app);
	};
}

/** Delete me: the person's row, and with it, by the schema's foreign keys, every device, past night, cheer,
 *  playlist, song setting, logged search and lyrics report kept under them (Keep me stamps each, `keepSinger`).
 *  Their other phones' nights go too, and take their rows; `keepSingerId` stays in the room tonight as a guest, and so does a night still
 *  holding a turn, so the queue keeps its singer. One transaction (#5422): a throw part way leaves the person whole.
 *  Other phones' sessions and the cheer counts go after. */
export function forgetPerson(app: KeptDeps, personId: string, keepSingerId: string | null = null): void {
	const holding = new Set(app.state.entries.map((e) => e.singerId));
	const theirs = app.singers.byPerson(personId);
	const singerIds = theirs.map((s) => s.id);
	app.db.transaction(() => {
		app.nights.forgetPerson(personId, singerIds);
		// D-34: tonight's playlists go back to the singer who stays, so the night keeps working.
		const stays = theirs.find((s) => s.id === keepSingerId);
		if (stays) app.playlists.handBack(personId, stays.id, stays.joinedAt);
		for (const s of theirs) if (s.id !== keepSingerId && !holding.has(s.id)) app.singers.delete(s.id);
		// The nights left become guests' (`participants.person_id` is ON DELETE SET NULL).
		app.people.delete(personId);
	});
	endSessions(app, theirs, keepSingerId ?? '');
	app.outbox.forgetCheerer([personId, ...singerIds]);
}
