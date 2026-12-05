// D-34 account and me (G-04, G-12, G-29 to G-32). `MeView` itself is D-01's, in ./state. Types and limits only.

import type { Slot } from './state';

/** `PATCH /api/me`: either, both, or neither (a no-op 200).
 *  @knipignore D-34's wire shape: the handler reads it field by field, and G-30 sends it inline. */
export interface MePatch {
	name?: string;
	slot?: Slot;
}

/** UTF-16 code units, the same count the name input's `maxlength` applies (G-30); one limit with the join's. */
export { NAME_MAX } from './join';
/** Ruling R2: the server-side floor; the copy takes `{min}` from here. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
/** DL-OWN-10: the login's username is its own field, not the display name. */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
/** After lower-casing: letters, numbers or _ (DL-BLD-42). */
export const USERNAME_RE = new RegExp(`^[a-z0-9_]{${USERNAME_MIN},${USERNAME_MAX}}$`);

export interface LoginRequest {
	username: string;
	password: string;
}

/** What a log-in hands back: nothing else, no ids, no counts, no history. */
export interface LoginPerson {
	name: string;
	slot: Slot;
}
