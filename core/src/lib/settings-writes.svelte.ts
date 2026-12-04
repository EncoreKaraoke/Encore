/*
 * THE SETTINGS WRITE MODEL, in one place because two scope routes perform it and the subtle half of it is a
 * fix that must not be re-broken by a copy that drifted: a refused write rolls back ONLY the fields it sent.
 *
 * There is no socket on a settings route. Every control writes a per-field patch which the server re-normalizes
 * over CURRENT values, so a stale page can only change the field it sends. The patch is applied optimistically —
 * a select that waits for a round trip reads as not having taken — and reconciled against the authoritative
 * response.
 */
import {
	mergeProfile,
	normalizeJoinOrigin,
	type ApiOk,
	type EffectiveSettings,
	type GlobalSettings,
	type ModelProfile,
	type ProfilePatch,
	type RoomSettings,
	type Rules
} from '$lib/contract';
import { GLOBAL_SETTINGS_GROUPS, type GlobalSettingsGroup } from '$lib/settings-groups';

/** shim: legacy-adapter. D-03 split the global write into PUT /api/admin/{group}; every control sends fields of one
 *  group, so the first field picks it. The Admin switch PRs (A-09, A-14, A-16) replace this. */
function globalPath(body: Record<string, unknown>): string {
	const field = Object.keys(body)[0] ?? '';
	const groups = Object.keys(GLOBAL_SETTINGS_GROUPS) as GlobalSettingsGroup[];
	const group = groups.find((g) => (GLOBAL_SETTINGS_GROUPS[g] as readonly string[]).includes(field)) ?? 'rules';
	return `/api/admin/${group}`;
}

type Scope = 'global' | 'room' | 'profile';

/** `base` with the fields `body` names taken from `from`: the write itself, the server's answer, or the rollback. */
function withFields(
	base: EffectiveSettings,
	scope: Scope,
	body: Record<string, unknown>,
	from: object
): EffectiveSettings {
	if (scope === 'profile')
		return { ...base, profile: mergeProfile(base.profile, body as ProfilePatch, from as ProfilePatch) };
	const picked = Object.fromEntries(Object.entries(from).filter(([field]) => field in body));
	return scope === 'global'
		? { ...base, global: { ...base.global, ...picked } }
		: { ...base, room: { ...base.room, ...picked } };
}

const PATHS: Record<Scope, (body: Record<string, unknown>) => string> = {
	global: globalPath,
	// shim: legacy-adapter. D-31 moved the room write to PUT /api/room/settings { patch } → ApiOk<RoomSettings>.
	room: () => '/api/room/settings',
	profile: () => '/api/admin/profile'
};

/** shim: legacy-adapter. D-46 gives rules its own field names: the old page's global fields, as `PUT /rules` takes them. */
function bodyOf(scope: Scope, body: Record<string, unknown>): object {
	if (scope === 'room') return { patch: body };
	if (scope !== 'global' || !('maxProcessesPerSinger' in body)) return body;
	const { maxProcessesPerSinger, ...rest } = body;
	return { ...rest, perSinger: maxProcessesPerSinger };
}

/** The scope's half of the server's answer: the room route's `ApiOk<RoomSettings>`, the profile route's
 *  `ApiOk<{ profile }>`, or, for a global field, D-46's `Rules` read back as the old page's fields. shim: the network
 *  route answers the effective address, not the saved one (`''` is "use the default"), so its saved value is the one
 *  sent, normalized as the server does. */
async function confirmedOf(scope: Scope, res: Response, body: Record<string, unknown>): Promise<object> {
	if (scope === 'profile') return ((await res.json()) as { data: { profile: ModelProfile } }).data.profile;
	if (scope === 'room') return ((await res.json()) as ApiOk<RoomSettings>).data;
	if ('joinOrigin' in body) return { joinOrigin: normalizeJoinOrigin(body.joinOrigin) ?? '' };
	const rules = ((await res.json()) as ApiOk<Rules>).data;
	return { maxProcessesPerSinger: rules.perSinger, maxPhones: rules.maxPhones };
}

export interface SettingsWrites {
	/** The live settings: the server's last word, plus any optimistic write and any drag frame. */
	readonly settings: EffectiveSettings;
	/** True while the last write stands refused. The scope shell reads it to show one destructive Alert. */
	readonly failed: boolean;
	/** Commit room-scope fields. */
	onroom: (body: Partial<RoomSettings>) => Promise<void>;
	/** Commit global-scope fields. */
	onglobal: (body: Partial<GlobalSettings>) => Promise<void>;
	/** Commit model profile fields (D-15). */
	onprofile: (body: ProfilePatch) => Promise<void>;
	/** Move one ROOM field on screen without writing, so a readout tracks the thumb. */
	liveRoom: <K extends keyof RoomSettings>(field: K, value: RoomSettings[K]) => void;
	/** The same, for a GLOBAL field. */
	liveGlobal: <K extends keyof GlobalSettings>(field: K, value: GlobalSettings[K]) => void;
}

/**
 * @param read the page's own `() => data.settings`, so a load re-run is re-adopted here rather than ignored.
 */
export function createSettingsWrites(read: () => EffectiveSettings): SettingsWrites {
	/* WRITABLE `$derived`, because a write lands optimistically AND a load re-run must re-adopt `data`. That is
	   exactly what writable `$derived` is; the `$state` + `untrack` + effect form this replaces was emulating it
	   one microtask late. */
	let settings = $derived(read());

	/* The last value the SERVER confirmed. `settings` moves on every drag frame; this does not, so a rejected
	   commit rolls back to what the server holds rather than to the dragged value it refused. Also
	   writable-derived: `patch()` assigns it on a confirmed write, and a load re-run re-adopts. */
	let committed = $derived(read());

	let failed = $state(false);

	async function patch(scope: Scope, body: Record<string, unknown>) {
		settings = withFields(settings, scope, body, body);
		failed = false;
		try {
			const res = await fetch(PATHS[scope](body), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(bodyOf(scope, body))
			});
			if (!res.ok) throw new Error('rejected');
			/* PER-FIELD ON SUCCESS TOO, and the reason is the one written on the failure path below — this path had
			   the same defect in mirror image, which is how it survived review: the careful argument sat eight lines
			   away from its own counterexample.
			   The response is the WHOLE effective settings object as it stood when the server handled THIS request.
			   Assigning it wholesale republished every field at that moment, so a slower write landing second
			   overwrote a newer one the server had already stored and confirmed. Reproduced: delay request A, flip
			   field X; while A is in flight flip field Y and let it confirm; when A's success lands, Y reverts on
			   screen while the server still holds the new Y — the UI and the server now disagree and nothing says so.
			   A per-field merge cannot do that: only the fields this write SENT are adopted, so a concurrent write's
			   confirmed value is never a casualty of someone else's round trip. */
			const confirmed = await confirmedOf(scope, res, body);
			settings = withFields(settings, scope, body, confirmed);
			/* `committed` TRACKS THE SAME SUBSET. It is the rollback target, so adopting the whole response here
			   would reintroduce the clobber on the next refusal: a field another write had moved would roll back to
			   this response's stale value rather than to what the server holds. */
			committed = withFields(committed, scope, body, confirmed);
		} catch {
			/* Only the fields THIS write sent go back, and to what the server holds NOW — every other field keeps
			   whatever landed while this request was in flight. Restoring a whole pre-request snapshot silently undid
			   a CONCURRENT write: flip two toggles, the second is accepted, the first is refused, and the refusal put
			   the accepted toggle back too, so a setting the server has stored reads as off. */
			settings = withFields(settings, scope, body, committed[scope]);
			failed = true;
		}
	}

	return {
		// GETTERS, not values: a plain property would snapshot the deriveds at construction and never move again.
		get settings() {
			return settings;
		},
		get failed() {
			return failed;
		},
		onroom: (body) => patch('room', body),
		onglobal: (body) => patch('global', body),
		onprofile: (body) => patch('profile', body as Record<string, unknown>),
		liveRoom: (field, value) => {
			settings = { ...settings, room: { ...settings.room, [field]: value } };
		},
		liveGlobal: (field, value) => {
			settings = { ...settings, global: { ...settings.global, [field]: value } };
		}
	};
}
