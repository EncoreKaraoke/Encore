// D-13: the room's setup checks. Fixed per id, so constants rather than `Check` fields. See docs/SERVER.md#setup-checks.
import type { Check } from './state';

export type CheckId = Check['id'];

/** Every check, in the order the room lists them (H-04 §3); the phone's list leaves out `screens`. */
export const CHECK_IDS = [
	'tv',
	'sound',
	'join',
	'make',
	'space',
	'screens',
	'test'
] as const satisfies readonly CheckId[];

/** Blockers nobody can hide or skip. */
export const HARD_CHECKS = ['tv', 'join'] as const satisfies readonly CheckId[];

/** Box problems: only the box's admin can fix them, and only the host or an admin can hide one for the room. */
export const BOX_CHECKS = ['join', 'make', 'space'] as const satisfies readonly CheckId[];

export const isCheckId = (id: unknown): id is CheckId => CHECK_IDS.includes(id as CheckId);
export const isHardCheck = (id: CheckId): boolean => (HARD_CHECKS as readonly CheckId[]).includes(id);
export const isBoxCheck = (id: CheckId): boolean => (BOX_CHECKS as readonly CheckId[]).includes(id);
