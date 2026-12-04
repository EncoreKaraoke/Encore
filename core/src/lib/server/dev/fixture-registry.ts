// The fixture registry (01 §7.1, D-32, TVS-40): every `?at=` moment, `?state=` name and override the loader
// accepts. A name that is not here is refused with bad_request, so a spec cannot quietly invent one.
// shortcut: holds the names this loader applies so far; each screen task adds its own `?state=` names here.

export const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
] as const;
export type Moment = (typeof MOMENTS)[number];

/** Each override and the values it takes (TVS-40 table, 01 §7.1 client and TV query overrides). */
export const OVERRIDES = {
	host: ['none', 'alex', 'me'],
	phase: ['warmup', 'peak', 'late'],
	offline: ['1'],
	maker: ['off'],
	storage: ['low'],
	people: ['0', '1', '8', '50'],
	line: ['0', '1', '10', '200'],
	names: ['short1', 'long63', 'emoji', 'rtl', 'combining'],
	reactions: ['0', '30']
} as const;
export type OverrideKey = keyof typeof OVERRIDES;
export type Overrides = { [K in OverrideKey]?: (typeof OVERRIDES)[K][number] };

/** `?state=` names; spellings the specs use for one state map to the same name. */
export const STATES = {
	paused: 'paused',
	idle: 'idle',
	'lock-all': 'lock-all',
	'locked-all': 'lock-all',
	lockall: 'lock-all',
	/** S-02: the page's `load` fails with a 500 (01 §7.1), so the error page renders in its place. */
	error: 'error',
	/** S-04: every page's HTTP-loaded data stays on the way (01 §7.1), so its skeleton and, after 5 s, the slow line show. */
	loading: 'loading',
	/** S-08: `/removed` as the removed phone sees it, with the host (else Alex) as who did it. */
	removed: 'removed',
	/** S-06: `/you` with the Leave confirm open; the page opens it on load, so the room is unchanged. */
	'confirm-leave': 'confirm-leave'
} as const;

export const isMoment = (v: unknown): v is Moment =>
	typeof v === 'string' && (MOMENTS as readonly string[]).includes(v);
export const isOverrideKey = (k: string): k is OverrideKey => Object.hasOwn(OVERRIDES, k);
export const isStateName = (v: string): v is keyof typeof STATES => Object.hasOwn(STATES, v);
