// Ready for tonight (H-03, H-04): the wire `Check` (03 D-13) as C12's `CheckView`, the six the phone lists in their
// order, what still needs fixing on this phone, who may skip one for the room, and which next step H-03 shows. Pure,
// so unit-tested.
import { HARD_CHECKS, isBoxCheck, type Check, type CheckId } from '$lib/contract';
import type { CheckView } from '$lib/party/types';
import { t } from '$lib/copy';
import { dots as dot } from '$lib/copy/sep';
import type { CheckWords } from '$lib/components/enc/checks/words';

/** C12's own words (#5852): the kit takes them as a prop, so the phone's copy stays here. */
export const CHECK_WORDS: CheckWords = {
	...t.room.check,
	wait: t.state.conn.wait,
	areas: { screens: t.host.control.screens.label, sound: t.room.areas.sound }
};

/** H-04 §3: the phone's order; `screens` is the admin's and the TV's, never listed here (G18 → D-13). */
export const CHECK_ORDER = ['tv', 'sound', 'join', 'make', 'space', 'test'] as const satisfies readonly CheckId[];

/** 24 h, the phone's clock ("21:40"). */
export function hhmm(iso: string): string {
	const d = new Date(iso);
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export interface CheckContext {
	/** On this phone's "Hide on my phone" list for tonight. */
	hiddenMine: (id: CheckId) => boolean;
	tvDown: boolean;
	/** First name of whoever asked (`askedAdmin.by`). */
	nameOf: (singerId: string) => string;
	/** `party.room.boxAdmin?.firstName`: who a box check's Ask goes to. */
	boxAdmin?: string;
	/** This phone is signed in as the box's admin (`party.me.isAdmin`): a box check opens its Admin page, no Ask. */
	admin?: boolean;
}

/** #5274: the Admin page that fixes each box check, for the admin's own phone. */
const ADMIN_FIX: Partial<Record<CheckId, string>> = {
	join: '/admin/network',
	make: '/admin/workers',
	space: '/admin/storage'
};

/** H-04 §4 `toView`: the server's base line, then what this phone adds, in the spec's order. Lean: the pill is the
 *  status, so a line only says what's wrong (Not ready, Needs you), and offline adds nothing (the banner says it). */
export function toView(c: Check, x: CheckContext): CheckView {
	const p = t.room.check;
	const notReady = c.state === 'not-ready';
	const mine = notReady && !c.hiddenForRoom && x.hiddenMine(c.id);
	const down = c.id === 'tv' && x.tvDown;
	// The TV's not-ready sentence is how to pair it, so it opens under the row's Details instead.
	const told = (c.state === 'needs-you' || notReady) && !c.hiddenForRoom && c.id !== 'tv' ? c.line : '';
	let line = down ? p.tv.down : told;
	if (c.askedAdmin && notReady)
		line = dot(
			line,
			c.askedAdmin.admin ? p.asked(c.askedAdmin.admin, hhmm(c.askedAdmin.at)) : p.askedAnon(hhmm(c.askedAdmin.at))
		);
	if (mine) line = dot(p.hiddenMine, line);
	const DETAILS: Partial<Record<CheckId, string>> = {
		tv: down ? undefined : c.line,
		join: x.admin ? p.join.adminDetail : p.join.ask,
		make: p.make.detail,
		space: p.space.detail
	};
	const details = notReady ? DETAILS[c.id] || undefined : undefined;
	// A box check's one fix is asking its admin (R4B-08), or for the admin opening its page (#5274); a dropped TV's is the
	// Open Screens link (H-04 §5).
	const adminHref = x.admin ? ADMIN_FIX[c.id] : undefined;
	const fix = down
		? undefined
		: c.box && notReady
			? adminHref
				? { label: p.openAdmin, action: 'admin.open', href: adminHref }
				: { label: p.ask(x.boxAdmin ?? t.box.adminWho()), action: 'admin.ask' }
			: c.fix;
	return {
		id: c.id,
		// H-04 §4: the phone's own name for the check (the wire's `name` is its copy key).
		name: c.id === 'screens' ? c.name : p[c.id].name,
		state: down ? 'not-ready' : c.state,
		line,
		...(details && { details }),
		...(fix && { fix }),
		...(c.askedAdmin && { askedAdmin: { by: x.nameOf(c.askedAdmin.by.singerId), at: hhmm(c.askedAdmin.at) } }),
		...(c.hiddenForRoom ? { hiddenFor: 'room' as const } : mine ? { hiddenFor: 'me' as const } : {}),
		lastChecked: hhmm(c.lastChecked)
	};
}

/** The six, in order; a check the server hasn't sent yet is left out rather than guessed. */
export function listed(checks: readonly Check[]): Check[] {
	return CHECK_ORDER.flatMap((id) => checks.find((c) => c.id === id) ?? []);
}

/** A check still to fix, by its state alone (C-01 §7): Not ready or Needs you. A Checking one counts only for a
 *  hard check, which blocks until Ready (#5083 ruling); a soft one doesn't yet. H-03's `toFix` and the drawer's
 *  `toFixOf` share it. */
export const needsFix = (c: { id: CheckId; state: Check['state'] }): boolean =>
	c.state === 'not-ready' ||
	c.state === 'needs-you' ||
	(c.state === 'checking' && (HARD_CHECKS as readonly CheckId[]).includes(c.id));

/** Still to fix on this phone: `needsFix`, not skipped for tonight, not hidden here. */
export const toFix = (views: readonly CheckView[]): CheckView[] => views.filter((v) => needsFix(v) && !v.hiddenFor);

/** Both hard checks Ready (`HARD_CHECKS`): guests can come in, so Start the party anyway is offered. */
export const hardOk = (views: readonly CheckView[]): boolean =>
	HARD_CHECKS.every((id) => views.find((v) => v.id === id)?.state === 'ready');

/** Skip for tonight (D-13, G7): never a hard check; a box check needs the host or an admin; any other, anyone. */
export const canHideForRoom = (id: CheckId, me: { isHost: boolean; isAdmin: boolean } | null): boolean =>
	!(HARD_CHECKS as readonly CheckId[]).includes(id) && (!isBoxCheck(id) || (!!me && (me.isHost || me.isAdmin)));

/** H-03 §3: which next step shows before the party starts. */
export type NextStep = { kind: 'blocked'; n: number } | { kind: 'soft'; n: number } | { kind: 'ready' };
export function nextStep(views: readonly CheckView[]): NextStep {
	const n = toFix(views).length;
	if (n === 0) return { kind: 'ready' };
	return hardOk(views) ? { kind: 'soft', n } : { kind: 'blocked', n };
}
