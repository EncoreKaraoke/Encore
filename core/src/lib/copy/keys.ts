// AR-39: the keys the server sends instead of prose. Each surface renders its own sentence from them.

/** 03 D-01's notice set (DL-BLD-25): `notice.<k>` in en.ts, `tv.notice.<k>` in en-tv.ts. */
export const NOTICE_KEYS = [
	'join',
	'skip',
	'pause',
	'play',
	'restart',
	'line',
	'host',
	'hostNow',
	'release',
	'lock',
	'open',
	'box-hidden',
	'duetSolo',
	'phase',
	'screen',
	'person',
	'crate'
] as const;
export type NoticeKey = (typeof NOTICE_KEYS)[number];

/** What a notice carries besides its key, already turned into display text by the caller. */
export interface NoticeArgs {
	by: string;
	what?: string;
	name?: string;
}

/** Box warnings (`boxWarnings[].key`, D-13): `box.<k>` in en.ts, `tv.box.<k>` in en-tv.ts. */
export const BOX_KEYS = ['maker', 'storage'] as const;
export type BoxKey = (typeof BOX_KEYS)[number];
