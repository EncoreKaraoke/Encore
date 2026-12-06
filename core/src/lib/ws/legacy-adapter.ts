// shortcut: old-UI shims, deleted by the switch PRs (ENC-YOU-090/ENC-ROOM-090 phone, ENC-TVC-090 TV); phase 9
// deletes the file. The socket's D-01 reader is legacy-socket.ts, apart so /tv never loads these phone shims.

// Relative, not `$lib`: the server loads this file at runtime for the slot shim below.
import {
	PALETTE_STOPS,
	nearestPaletteStop,
	paletteStopAt,
	type ProcessSettings,
	type ProfilePatch,
	type Slot
} from '../contract';
import { singerSlots as SINGER_SLOTS } from '../design/tokens';

// shim: legacy-adapter. Singers have a slot 1-10 now (D-27); the old screens draw a hex from the 48-hue wheel.
// Slot N reads as the wheel stop at N/10 of the way round, and a hex the old ring picked maps back to the nearest
// slot, so slot -> colour -> slot round-trips. Deleted with the wheel by the switch PRs.
const SLOT_STEP = PALETTE_STOPS.length / SINGER_SLOTS;

export function legacySlotColor(slot: Slot): string {
	return paletteStopAt((slot - 1) * SLOT_STEP).fill;
}

export function slotOfLegacyColor(hex: string): Slot {
	const index = PALETTE_STOPS.indexOf(nearestPaletteStop(hex));
	return ((Math.round(index / SLOT_STEP) % SINGER_SLOTS) + 1) as Slot;
}

// The failed-turn shim lives in legacy-entry.ts, so /tv can read it without this file.
export { legacyEntries, legacyEntry, type LegacyEntry } from './legacy-entry';

// shim: legacy-adapter — D-15 moved the model settings into the model profile. The old Server page reads them as
// `processSettingsOf(settings.profile)` and writes today's flat names through this, onto `PUT /api/admin/profile`.
// The A-09 switch PR deletes it.
export function legacyProfilePatch(body: Partial<ProcessSettings>): ProfilePatch {
	const stems: NonNullable<ProfilePatch['stems']> = {};
	const align: NonNullable<ProfilePatch['align']> = {};
	if (body.defaultEngine !== undefined) stems.engine = body.defaultEngine;
	if (body.defaultModel !== undefined) stems.model = body.defaultModel;
	if (body.enqueueUpgrade !== undefined) stems.autoUpgrade = body.enqueueUpgrade;
	if (body.upgradeEngine !== undefined) stems.upgradeEngine = body.upgradeEngine;
	if (body.upgradeModel !== undefined) stems.upgradeModel = body.upgradeModel;
	if (body.asrModel !== undefined) align.asrModel = body.asrModel;
	if (body.syncMode !== undefined) align.mode = body.syncMode === 'forced' ? 'word' : 'line';
	return {
		...(Object.keys(stems).length ? { stems } : {}),
		...(Object.keys(align).length ? { align } : {}),
		...(body.defaultFetcher !== undefined ? { fetch: { source: body.defaultFetcher } } : {})
	};
}
