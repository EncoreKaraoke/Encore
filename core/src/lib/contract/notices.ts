// AR-39 / DL-BLD-25: the notice keys the server sends (03 D-01). Each surface renders its own sentence:
// `notice.<k>` in copy/en.ts, `tv.notice.<k>` in copy/en-tv.ts.

export const NOTICE_KEYS = [
	'join',
	'skip',
	// #5676: a break skip; `what` is the part, 'intro' | 'solo' | 'outro'.
	'skipGap',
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
	'duetDeclined',
	'phase',
	'screen',
	'person',
	'crate',
	'endNight'
] as const;
export type NoticeKey = (typeof NOTICE_KEYS)[number];
export type NoticeWireKey = `notice.${NoticeKey}`;
