// H-04 §4: the wire `Check` (D-13) as the row C12 draws, and who may skip one for the room. Pure, so unit-tested.
import { t } from '$lib/copy';
import { HARD_CHECKS, isBoxCheck, type Check, type CheckId } from '$lib/contract';
import type { CheckView } from '$lib/party/types';

/** The phone's list, in H-04 §3's fixed order: `screens` is the admin's and the TV's, never the phone's. */
export const PHONE_CHECKS = ['tv', 'sound', 'join', 'make', 'space', 'test'] as const satisfies readonly CheckId[];

/** "21:40": 24 h on the phone's own clock (H-04 §4). */
export function hhmm(iso: string): string {
	const d = new Date(iso);
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export interface CheckCtx {
	/** `party.room.boxAdmin?.firstName`: who a box check's Ask goes to. */
	admin?: string;
	tvDown: boolean;
	offline: boolean;
	hiddenMine: (id: CheckId) => boolean;
	/** The asker's name, for `askedAdmin.by`. */
	nameOf: (singerId: string) => string;
}

const p = t.room.check;
const NAME: Record<CheckId, string> = {
	tv: p.tv.name,
	sound: p.sound.name,
	join: p.join.name,
	make: p.make.name,
	space: p.space.name,
	screens: t.room.areas.screens,
	test: p.test.name
};

export function toView(c: Check, x: CheckCtx): CheckView {
	const ready = c.state === 'ready';
	const notReady = c.state === 'not-ready';
	const mine = notReady && !c.hiddenForRoom && x.hiddenMine(c.id);
	const down = c.id === 'tv' && x.tvDown;
	// The server composes the base sentence (D-13); the phone adds the Skipped, Asked, Hidden and Last checked parts.
	let line = down ? p.tv.down : c.hiddenForRoom ? p.skippedLine(c.line) : c.line;
	if (c.askedAdmin && notReady)
		line += c.askedAdmin.admin
			? p.asked(c.askedAdmin.admin, hhmm(c.askedAdmin.at))
			: p.askedAnon(hhmm(c.askedAdmin.at));
	if (mine) line = p.hiddenMine + line;
	if (x.offline) line += p.lastChecked(hhmm(c.lastChecked));
	const who = x.admin ? `${t.box.adminWho(x.admin)},` : t.box.adminWho();
	// A box check's one fix is asking its admin (R4B-08); a dropped TV's is the Open Screens link (H-04 §5).
	const fix = down
		? undefined
		: c.box && notReady
			? { label: p.ask(x.admin ?? t.box.adminWho()), action: 'admin.ask' }
			: c.fix;
	return {
		id: c.id,
		state: down ? 'not-ready' : c.state,
		name: NAME[c.id],
		line,
		...(!ready && (c.box ? { details: p.boxJob(who) } : c.details ? { details: c.details } : {})),
		...(fix && { fix }),
		...(c.askedAdmin && { askedAdmin: { by: x.nameOf(c.askedAdmin.by.singerId), at: hhmm(c.askedAdmin.at) } }),
		...(c.hiddenForRoom ? { hiddenFor: 'room' as const } : mine ? { hiddenFor: 'me' as const } : {}),
		lastChecked: hhmm(c.lastChecked)
	};
}

/** Skip for tonight (D-13, G7): never a hard check; a box check needs the host or an admin; anyone else's, anyone. */
export const canHideForRoom = (id: CheckId, me: { isHost: boolean; isAdmin: boolean } | null): boolean =>
	!(HARD_CHECKS as readonly CheckId[]).includes(id) && (!isBoxCheck(id) || (!!me && (me.isHost || me.isAdmin)));

/** The phone's rows, in that order. */
export function phoneChecks(checks: Check[]): Check[] {
	const byId = new Map(checks.map((c) => [c.id, c]));
	return PHONE_CHECKS.flatMap((id) => byId.get(id) ?? []);
}
