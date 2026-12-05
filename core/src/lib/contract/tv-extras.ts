// 03 D-48: TV extras, per-box flags for heavier TV effects, every one off by default. The catalogue is the server's
// (`server/tv-extras.ts`); a TV reads only its effective on/off map. See docs/SERVER.md#tv-extras.

/** In the catalogue's order (DL-BLD-51 puts `hype-meter` after `dense-cheers`). `music-video-bg` is reserved, unlisted. */
export const TV_EXTRA_KEYS = [
	'beat-visualizer',
	'glow-flicker',
	'dense-cheers',
	'hype-meter',
	'phase-crossfade',
	'music-video-bg'
] as const;
export type TvExtraKey = (typeof TV_EXTRA_KEYS)[number];

export interface TvExtraDef {
	key: TvExtraKey;
	/** Copy keys (`admin.tvExtras.key.*`), never shown raw. */
	label: string;
	description: string;
	/** Off until it graduates (TV-67, PH-06): a missing switch reads as this. */
	default: boolean;
	/** What the extra may add while it is on (04 §12.1). */
	budget: { maxLayers: number; maxAnimations: number; frameMsP95: number; heapMb: number };
	/** Copy key: what the TV shows with it off. */
	fallback: string;
	/** False keeps it out of A-25 until it ships. */
	listed: boolean;
}

export interface TvExtraAutoOff {
	at: string;
	screenId: string;
	reason: 'fps' | 'long-frames';
	medianFps: number;
	longFrames: number;
}

export interface TvExtraState {
	key: TvExtraKey;
	/** The admin's switch, per box. */
	enabled: boolean;
	/** `auto-off`: a TV turned it off for its session; `enabled` stays the admin's choice. */
	status: 'on' | 'off' | 'auto-off';
	autoOff?: TvExtraAutoOff;
}

/** What a TV renders: the effective on/off for that one screen. */
export type TvExtrasMap = Partial<Record<TvExtraKey, boolean>>;
