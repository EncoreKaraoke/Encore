// Settings persistence across three scopes: GLOBAL is a singleton (box-wide limits); the MODEL PROFILE is one row (D-15: what every worker runs, and the quality ceiling, D-31); ROOM is keyed by room id (what one party sees). Both are read/written whole through shared normalizers, so an untrusted payload degrades to valid values per-field instead of persisting garbage; reads re-normalize too, since a stale stored pairing must degrade rather than be served.

import { eq } from 'drizzle-orm';
import type { DB } from '../db/index';
import { readOnce } from '../db/row-cache';
import { globalSettings, modelProfile, roomSettings } from '../db/schema';
import {
	type GlobalSettings,
	type StoredRoomSettings,
	type EffectiveSettings,
	type ModelProfile,
	type ProcessSettings,
	processSettingsOf,
	DEFAULT_GLOBAL_SETTINGS,
	DEFAULT_MODEL_PROFILE,
	DEFAULT_ROOM_SETTINGS,
	normalizeGlobalSettings,
	normalizeModelProfile,
	normalizeRoomSettings
} from '../../contract';
import { isListShelves, type ListShelves } from '../../contract/lists';

const SINGLETON = 'singleton';
const PROFILE_ID = 'default';

/** `list_shelves` read back: undefined, so the default stands, when it is unset or not JSON (#6103). */
function parsed(json: string | null): ListShelves | undefined {
	try {
		const v: unknown = json === null ? undefined : JSON.parse(json);
		return isListShelves(v) ? v : undefined;
	} catch {
		return undefined;
	}
}

export class SettingsRepository {
	private readonly db: DB;
	constructor(db: DB) {
		this.db = db;
	}

	// The three rows as stored, kept until a write to their table (db/row-cache.ts).
	#globalRow() {
		return readOnce(
			this.db,
			'global_settings',
			() => this.db.select().from(globalSettings).where(eq(globalSettings.id, SINGLETON)).all()[0]
		);
	}
	#roomRow(roomId: string) {
		return readOnce(
			this.db,
			`room_settings:${roomId}`,
			() => this.db.select().from(roomSettings).where(eq(roomSettings.roomId, roomId)).all()[0]
		);
	}
	#profileRow() {
		return readOnce(
			this.db,
			'model_profile',
			() => this.db.select().from(modelProfile).where(eq(modelProfile.id, PROFILE_ID)).all()[0]
		);
	}

	getGlobal(): GlobalSettings {
		const row = this.#globalRow();
		if (!row) return { ...DEFAULT_GLOBAL_SETTINGS };
		return normalizeGlobalSettings({
			joinOrigin: row.joinOrigin,
			maxProcessesPerSinger: row.maxProcessesPerSinger,
			maxPhones: row.maxPhones
		});
	}

	setGlobal(input: Partial<GlobalSettings> | null | undefined): GlobalSettings {
		const current = this.getGlobal();
		// Fall back to CURRENT values, not hardcoded defaults: rejecting one invalid field must not discard an unrelated choice the user already made.
		const next = normalizeGlobalSettings({ ...current, ...(input ?? {}) }, current);
		this.db
			.insert(globalSettings)
			.values({ id: SINGLETON, ...next })
			.onConflictDoUpdate({ target: globalSettings.id, set: next })
			.run();
		return next;
	}

	/** D-49's two JSON columns as stored, unparsed: `server/banned.ts` reads and judges them. */
	getBanColumns(): { bannedSongs: string | null; shamePhrases: string | null } {
		const row = this.#globalRow();
		return { bannedSongs: row?.bannedSongs ?? null, shamePhrases: row?.shamePhrases ?? null };
	}

	/** D-49 (#3583): the built-in ban let through; false with no row. */
	getBuiltinBanAllowed(): boolean {
		return this.#globalRow()?.builtinBanAllowed ?? false;
	}

	setBuiltinBanAllowed(allowed: boolean): void {
		this.db
			.insert(globalSettings)
			.values({ id: SINGLETON, ...this.getGlobal(), builtinBanAllowed: allowed })
			.onConflictDoUpdate({ target: globalSettings.id, set: { builtinBanAllowed: allowed } })
			.run();
	}

	/** D-48's `tv_extras` as stored, unparsed: `server/tv-extras.ts` reads and judges it. */
	getTvExtrasColumn(): string | null {
		return this.#globalRow()?.tvExtras ?? null;
	}

	/** #6103's `lists_on` as stored, unparsed: `server/lists/service.ts` reads and judges it. */
	getListsOnColumn(): string | null {
		return this.#globalRow()?.listsOn ?? null;
	}

	/** A-14 (#4899): the last https proxy address saved; '' with none. */
	getProxyOrigin(): string {
		return this.#globalRow()?.proxyOrigin ?? '';
	}

	setProxyOrigin(origin: string): void {
		this.db
			.insert(globalSettings)
			.values({ id: SINGLETON, ...this.getGlobal(), proxyOrigin: origin })
			.onConflictDoUpdate({ target: globalSettings.id, set: { proxyOrigin: origin } })
			.run();
	}

	/** Writes one of the box's JSON columns (D-48, D-49, #6103) on the singleton row, edited in place (DL-OWN-02). */
	setBanColumn(column: 'bannedSongs' | 'shamePhrases' | 'tvExtras' | 'listsOn', json: string | null): void {
		this.db
			.insert(globalSettings)
			.values({ id: SINGLETON, ...this.getGlobal(), [column]: json })
			.onConflictDoUpdate({ target: globalSettings.id, set: { [column]: json } })
			.run();
	}

	getRoom(roomId: string): StoredRoomSettings {
		const row = this.#roomRow(roomId);
		if (!row) return { ...DEFAULT_ROOM_SETTINGS };
		return normalizeRoomSettings({
			queueOrder: row.queueOrder,
			tvProgressStyle: row.tvProgressStyle,
			tvBehind: row.tvBehind,
			tvDimLate: row.tvDimLate,
			tvNextMode: row.tvNextMode,
			tvQrMode: row.tvQrMode,
			tvCodeShown: row.tvCodeShown,
			lyricsBall: row.lyricsBall,
			lyricsHighlight: row.lyricsHighlight,
			lyricsLeadMs: row.lyricsLeadMs,
			lyricsScalePct: row.lyricsScalePct,
			lyricsFont: row.lyricsFont,
			lyricsCase: row.lyricsCase,
			lyricsRomanization: row.lyricsRomanization,
			lyricsTranslation: row.lyricsTranslation,
			lyricsLinesBefore: row.lyricsLinesBefore,
			lyricsLinesAfter: row.lyricsLinesAfter,
			guideLevelDefault: row.guideLevelDefault,
			presenceGraceMinutes: row.presenceGraceMinutes,
			tvReactions: row.tvReactions,
			upForGrabs: row.upForGrabs,
			whoCanSkip: row.whoCanSkip,
			autoStartSec: row.autoStartSec,
			callWaitSec: row.callWaitSec,
			songsPerGuest: row.songsPerGuest,
			audioOutput: row.audioOutput,
			phasePeakAt: row.phasePeakAt,
			phaseLateAt: row.phaseLateAt,
			listShelves: parsed(row.listShelves)
		});
	}

	setRoom(input: Partial<StoredRoomSettings> | null | undefined, roomId: string): StoredRoomSettings {
		const current = this.getRoom(roomId);
		const next = normalizeRoomSettings({ ...current, ...(input ?? {}) }, current);
		const row = { ...next, listShelves: JSON.stringify(next.listShelves) };
		this.db
			.insert(roomSettings)
			.values({ roomId, ...row })
			.onConflictDoUpdate({ target: roomSettings.roomId, set: row })
			.run();
		return next;
	}

	/** Whether this room has ever written settings — lets boot seed a default without stomping a choice. */
	hasRoom(roomId: string): boolean {
		return this.#roomRow(roomId) !== undefined;
	}

	/** The model profile (D-15 B2). A missing or unreadable row reads as the defaults, never as an error. */
	getProfile(): ModelProfile {
		const row = this.#profileRow();
		if (!row) return normalizeModelProfile(DEFAULT_MODEL_PROFILE);
		let stored: unknown = null;
		try {
			stored = JSON.parse(row.profile);
		} catch {
			// An unreadable row degrades to the defaults, per field, like every other settings read.
		}
		return normalizeModelProfile(stored, DEFAULT_MODEL_PROFILE);
	}

	/** A partial patch over the current profile; an invalid field keeps its current value. */
	setProfile(input: unknown): ModelProfile {
		const current = this.getProfile();
		const patch = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
		const merged = {
			...current,
			...patch,
			stems: { ...current.stems, ...(patch.stems as object | undefined) },
			align: { ...current.align, ...(patch.align as object | undefined) },
			fetch: { ...current.fetch, ...(patch.fetch as object | undefined) },
			quality: { ...current.quality, ...(patch.quality as object | undefined) }
		};
		const next = normalizeModelProfile(merged, current);
		const profile = JSON.stringify(next);
		this.db
			.insert(modelProfile)
			.values({ id: PROFILE_ID, profile })
			.onConflictDoUpdate({ target: modelProfile.id, set: { profile } })
			.run();
		return next;
	}

	/** A-16's rules save (#5458): the profile and the box limits in one transaction, so a failing write saves neither. */
	saveRules(profile: ModelProfile | null, global: Partial<GlobalSettings> | null): void {
		this.db.transaction(() => {
			if (profile) this.setProfile(profile);
			if (global) this.setGlobal(global);
		});
	}

	/** The box settings with the profile's job settings beside them: what starting a process reads. */
	getJobSettings(): GlobalSettings & ProcessSettings {
		return { ...this.getGlobal(), ...processSettingsOf(this.getProfile()) };
	}

	/** Every layer — what `queue:sync` carries and what a client renders. */
	getEffective(roomId: string): EffectiveSettings {
		return { global: this.getGlobal(), room: this.getRoom(roomId), profile: this.getProfile() };
	}
}
