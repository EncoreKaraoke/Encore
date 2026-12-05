// D-48: TV extras on the server. The catalogue is a constant; the box's switches are `global_settings.tv_extras`; a
// screen that can't keep its frame budget turns an extra off for its own session, held here in memory. A TV only ever
// reads `effectiveFor(screenId)`. See docs/SERVER.md#tv-extras.
// shortcut: auto-off is per session and resets when the box restarts (D-48's intent: a restarted box tries again);
// store a per-screen flag only if a box is found flapping across restarts.
import {
	TV_EXTRA_KEYS,
	type TvExtraAutoOff,
	type TvExtraDef,
	type TvExtraKey,
	type TvExtraState,
	type TvExtrasAdmin,
	type TvExtrasMap
} from '../contract';
import type { SettingsRepository } from './state/settings-repository';

const def = (
	key: TvExtraKey,
	copy: string,
	budget: TvExtraDef['budget'],
	{ listed = true, default: on = false }: { listed?: boolean; default?: boolean } = {}
): TvExtraDef => ({
	key,
	label: `admin.tvExtras.key.${copy}.label`,
	description: `admin.tvExtras.key.${copy}.what`,
	default: on,
	budget,
	fallback: `admin.tvExtras.key.${copy}.fallback`,
	listed
});

/** 04 §12.1, in TV_EXTRA_KEYS' order. `music-video-bg` is reserved (P2, not built) and unlisted. Every extra is off by
 *  default (PH-06); graduating one (TV-67) is a PR that adds `{ default: true }` to its row and nothing else, which
 *  `scripts/extras-graduation.mjs` refuses unless its trace was green on the last 3 nightly runs. `glow-flicker`'s
 *  14 ms is 16 here: frames are measured as rAF gaps, never under 16.7 at 60 Hz (#2173). */
export const TV_EXTRA_DEFS: readonly TvExtraDef[] = [
	def('beat-visualizer', 'beatVisualizer', { maxLayers: 1, maxAnimations: 0, frameMsP95: 16, heapMb: 6 }),
	def('glow-flicker', 'glowFlicker', { maxLayers: 2, maxAnimations: 2, frameMsP95: 16, heapMb: 1 }),
	def('dense-cheers', 'denseCheers', { maxLayers: 1, maxAnimations: 2, frameMsP95: 16, heapMb: 2 }),
	def('hype-meter', 'hypeMeter', { maxLayers: 1, maxAnimations: 0, frameMsP95: 16, heapMb: 1 }),
	def('phase-crossfade', 'phaseCrossfade', { maxLayers: 1, maxAnimations: 1, frameMsP95: 16, heapMb: 8 }),
	def(
		'music-video-bg',
		'musicVideoBg',
		{ maxLayers: 2, maxAnimations: 1, frameMsP95: 16, heapMb: 24 },
		{ listed: false }
	)
];

export const isKey = (k: unknown): k is TvExtraKey =>
	typeof k === 'string' && (TV_EXTRA_KEYS as readonly string[]).includes(k);
export const isListed = (k: string): k is TvExtraKey => TV_EXTRA_DEFS.some((d) => d.key === k && d.listed);

/** A screen's `tv:extra-off` report (D-48), as the TV half hands it in once it has passed the frame guard. */
export type ExtraOffReport = Omit<TvExtraAutoOff, 'at' | 'screenId'> & { key: TvExtraKey };

export class TvExtras {
	#rev = 0;
	/** Per screen, the extras it turned off this session. */
	#offFor = new Map<string, Set<TvExtraKey>>();
	/** Per extra, the first screen's report, until the admin switches that extra again. */
	#autoOff = new Map<TvExtraKey, TvExtraAutoOff>();

	constructor(
		private readonly settings: Pick<SettingsRepository, 'getTvExtrasColumn' | 'setBanColumn'>,
		private readonly defs: readonly TvExtraDef[] = TV_EXTRA_DEFS
	) {}

	/** Bumped on every change, a write or an auto-off. */
	get rev(): number {
		return this.#rev;
	}

	/** Every listed extra's state, in catalogue order: a key missing from the stored JSON takes its `default`. */
	state(): TvExtraState[] {
		const stored = new Map(
			this.#stored().flatMap((s) => (isKey(s.key) && typeof s.enabled === 'boolean' ? [[s.key, s.enabled]] : []))
		);
		return this.defs
			.filter((d) => d.listed)
			.map(({ key, default: on }) => {
				const autoOff = this.#autoOff.get(key);
				if (!(stored.get(key) ?? on)) return { key, enabled: false, status: 'off' };
				return autoOff ? { key, enabled: true, status: 'auto-off', autoOff } : { key, enabled: true, status: 'on' };
			});
	}

	admin(): { defs: TvExtraDef[]; state: TvExtraState[] } {
		return { defs: [...this.defs], state: this.state() };
	}

	/** The admin's switch (D-48). Either way it clears the auto-off, on every screen: switching on is "try again". */
	set(key: TvExtraKey, enabled: boolean): TvExtraState {
		const stored = this.#stored();
		// Entries this build doesn't know (a downgrade) are kept as they were.
		const others = stored.filter((s) => s.key !== key);
		const next = { key, enabled, status: enabled ? 'on' : 'off' } satisfies TvExtraState;
		this.settings.setBanColumn('tvExtras', JSON.stringify([...others, next]));
		this.#autoOff.delete(key);
		for (const keys of this.#offFor.values()) keys.delete(key);
		this.#rev++;
		return this.state().find((s) => s.key === key)!;
	}

	/** A screen gave up on an extra (TV-66). False when there was nothing to turn off: the admin's switch is off, or
	 *  this screen had already turned it off (idempotent, so no second Needs-you row). */
	reportOff(screenId: string, r: ExtraOffReport, now: number): boolean {
		const current = this.state().find((s) => s.key === r.key);
		if (!current?.enabled) return false;
		const keys = this.#offFor.get(screenId) ?? new Set<TvExtraKey>();
		if (keys.has(r.key)) return false;
		keys.add(r.key);
		this.#offFor.set(screenId, keys);
		// The first screen to report names the auto-off; a second one only turns it off for itself.
		if (!this.#autoOff.has(r.key))
			this.#autoOff.set(r.key, {
				at: new Date(now).toISOString(),
				screenId,
				reason: r.reason,
				medianFps: r.medianFps,
				longFrames: r.longFrames
			});
		this.#rev++;
		return true;
	}

	/** A screen's session ended (it reloaded or left): it tries every extra again. */
	forgetScreen(screenId: string): void {
		this.#offFor.delete(screenId);
	}

	/** What one screen renders: `enabled && !autoOffForThisScreen`, or the dev override (`?extras=`) when given. */
	effectiveFor(screenId: string, override?: TvExtrasMap): TvExtrasMap {
		if (override) return override;
		const off = this.#offFor.get(screenId);
		return Object.fromEntries(this.state().map((s) => [s.key, s.enabled && !off?.has(s.key)]));
	}

	/** The stored entries, as written. Bad JSON reads as nothing stored: every extra off. */
	#stored(): { key: unknown; enabled?: unknown }[] {
		try {
			const parsed: unknown = JSON.parse(this.settings.getTvExtrasColumn() ?? '[]');
			return Array.isArray(parsed) ? parsed.filter((s) => s && typeof s === 'object') : [];
		} catch {
			return [];
		}
	}
}

/** A-25's read: the catalogue and state, the names of the screens its auto-offs name, and how many screens are on
 *  the box now. `screens` is the box's live list, so a screen gone since is left out and the page names it by id. */
export function withScreens(
	base: { defs: TvExtraDef[]; state: TvExtraState[] },
	screens: readonly { id: string; name: string }[]
): TvExtrasAdmin {
	const named = new Set(base.state.flatMap((s) => (s.autoOff ? [s.autoOff.screenId] : [])));
	return {
		...base,
		screens: screens.filter((s) => named.has(s.id)).map(({ id, name }) => ({ id, name })),
		connected: screens.length
	};
}

/** The app's extras, made on first use for an app built without them. */
export function tvExtrasOf(app: { tvExtras?: TvExtras; settings: SettingsRepository }): TvExtras {
	return (app.tvExtras ??= new TvExtras(app.settings));
}
