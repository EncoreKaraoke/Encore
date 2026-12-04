// D-34 account and me (G-04, G-12, G-29 to G-32). `MeView` itself is D-01's, in ./state. Types and limits only.

import type { Slot } from './state';

/** `PATCH /api/me`: either, both, or neither (a no-op 200). */
export interface MePatch {
	name?: string;
	slot?: Slot;
}

/** UTF-16 code units, the same count the name input's `maxlength` applies (G-30); one limit with the join's. */
export { NAME_MAX } from './join';
// The password and log-in below are D-34 slice 3's (#1955), defined with slice 1's contract; each `@knipignore` goes
// when that slice imports it.
/** Ruling R2: the server-side floor; the copy takes `{min}` from here. @knipignore */
export const PASSWORD_MIN = 8;
/** @knipignore */
export const PASSWORD_MAX = 128;
/** DL-OWN-10: the login's username is its own field, not the display name. @knipignore */
export const USERNAME_MIN = 3;
/** @knipignore */
export const USERNAME_MAX = 24;
/** After lower-casing: letters, numbers or _ (DL-BLD-42). @knipignore */
export const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

/** @knipignore */
export interface LoginRequest {
	username: string;
	password: string;
}

/** What a log-in hands back: nothing else, no ids, no counts, no history. @knipignore */
export interface LoginPerson {
	name: string;
	slot: Slot;
}
