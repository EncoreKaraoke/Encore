// D-33: what the four join screens read before a session exists, and the one join write (03 §D-33). The request
// guard is hand-written (API-02): a wrong shape is `bad_request`, never a crash or a silent default.
import type { MeView, Slot } from './state';
import type { OpId } from './socket';
import { normalizeRoomCodeInput, CODE_LENGTH } from './core/room-code';
import { foldText } from './core/text';

/** A guest's name as stored (#3820): `foldText` (NFC, no C0 controls) with C1 controls and invisible format
 *  characters dropped. U+200D and the tag characters (U+E0020\u2013E007F) stay, since emoji sequences need them (a
 *  Scotland flag is tags, #5304); `guestNameKey` drops them too. */
export const guestName = (raw: string): string =>
	foldText(raw.replace(/(?![\u200d\u{e0020}-\u{e007f}])[\p{Cf}\u0080-\u009f]/gu, ''));

/** A name as D-34's one-name-per-room check compares it: every default-ignorable and the braille blank dropped,
 *  NFKC, then case folded, so a hidden mark, a filler or a fullwidth letter never makes a second "Alex". Empty
 *  means nothing visible is left. Cross-script lookalikes (UTS #39) are not caught. */
export const guestNameKey = (name: string): string =>
	foldText(name.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, '').normalize('NFKC')).toLowerCase();

export interface JoinPreview {
	/** The room's name, e.g. "Alex's living room". */
	party: string;
	/** People here now, not counting you. */
	here: number;
	/** The singer on stage, if any (G-01's live line). */
	now?: { firstName: string };
	/** Display names of people in the room tonight (here and away), for the clash check. */
	names: string[];
	/** Slot -> the display name of the person who took it first (R4A-19: one name). */
	taken: Partial<Record<Slot, string>>;
	/** A free slot when one exists, else the least-used (D-27, R9). */
	suggestedSlot: Slot;
	/** Set ONLY from this request's cookies -> the phone shows G-03. */
	you?: { name: string; slot: Slot };
	/** `here >= cap` and you hold no seat (D-18). */
	full: boolean;
	/** The room's cap; 0 = no cap (D-18, R7). */
	cap: number;
}

export interface JoinRequest {
	/** 4 letters + 2 digits; case-insensitive, spaces stripped. */
	code: string;
	/** UUID minted on the first tap, reused on retry (D-20). */
	opId: OpId;
	/** 1..16 UTF-16 units after trim; required unless `returning`. */
	name?: string;
	/** Required unless `returning`. */
	slot?: Slot;
	/** G-01 "That's me", G-03 "Start singing", G-04 after a login. */
	returning?: true;
}

export interface JoinResult {
	me: MeView;
}

/** The longest display name, in UTF-16 units, the same count as the input's `maxlength` (D-33). */
export const NAME_MAX = 16;
const OP_ID_MAX = 64;
const SLOT_MAX = 10;

/** A `JoinRequest` from an untrusted body, or null for any wrong shape. `name` comes back trimmed; with `returning`
 *  the body's `name` and `slot` are dropped, since a returning join reads the person from the cookies only. */
export function parseJoinRequest(body: unknown): JoinRequest | null {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
	const b = body as Record<string, unknown>;
	if (typeof b.code !== 'string' || typeof b.opId !== 'string') return null;
	const code = normalizeRoomCodeInput(b.code);
	if (code.length !== CODE_LENGTH) return null;
	if (!b.opId || b.opId.length > OP_ID_MAX) return null;
	if (b.returning !== undefined && b.returning !== true) return null;
	if (b.returning === true) return { code, opId: b.opId, returning: true };
	if (typeof b.name !== 'string') return null;
	const name = guestName(b.name);
	if (!guestNameKey(name) || name.length > NAME_MAX) return null;
	const slot = b.slot;
	if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > SLOT_MAX) return null;
	return { code, opId: b.opId, name, slot: slot as Slot };
}
