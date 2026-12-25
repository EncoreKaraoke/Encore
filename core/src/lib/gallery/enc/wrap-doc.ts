// #5641's live case (C11 `?case=live-wrap`): lines too wide for two TV-08 rows at the old column's 38 (two rows the stage's
// fit then wrapped, lighting both lines of a row at once; most are two full rows at the lyric box's 46, #6272), in the scripts the owner saw it in. Each is word-timed (its words spread evenly) or line-timed (no word times), 8 s
// long, 10 s apart. Tests and the shot spec name a line by `WRAP_LINES[i].name` and seek to its `start`.
import type { LyricLine, LyricsDoc } from '$lib/tv/lyrics';

const EN = 'We sang it loud under the paper lanterns until the morning light came up over the harbour';
const EN_LONG = `${EN} and we kept on singing every single verse again`;
const KO = '우리는 밤새도록 함께 노래를 부르며 춤을 추었지 그 노래';
const KO_LONG = `${KO} 다시 또 노래하자 우리 모두 함께`;
const RU = 'Мы пели громко под бумажными фонарями до самого утра над гаванью';
/** Word-timed Thai as the worker's words, which the TV spaces (`wordGap`). */
const TH = 'เรา ร้องเพลง ด้วยกัน ตลอด ทั้งคืน จนถึง เช้า วันใหม่ ที่ สดใส และ ร้อง อีกครั้ง';
/** #5655: Thai as written, with no spaces: one unit wider than a row. */
const TH_UNSPACED = TH.replaceAll(' ', '');
/** #5655: a word wider than a row. */
const LONG_WORD = `We sang ${'la'.repeat(30)} until the morning`;
/** An authored caption cue's two lines (#5656): each its own row. */
const CUE = 'We sang it loud under paper lanterns\nuntil dawn came up over the harbour';

export const WRAP_LINE_SEC = 8;

/** Word-timed: the words spread evenly over the line, each a little short of the next. */
const worded = (start: number, text: string): LyricLine => {
	const parts = text.split(/\s+/);
	const span = WRAP_LINE_SEC / parts.length;
	const words = parts.map((word, i) => ({ word, start: start + i * span, end: start + (i + 0.9) * span }));
	return { start, end: start + WRAP_LINE_SEC, text, words };
};
const lineTimed = (start: number, text: string): LyricLine => ({ start, end: start + WRAP_LINE_SEC, text, words: [] });

const CASES = [
	['latin-worded', worded, EN],
	['latin-line-timed', lineTimed, EN],
	['latin-worded-long', worded, EN_LONG],
	['korean-worded', worded, KO],
	['korean-worded-long', worded, KO_LONG],
	['korean-line-timed-long', lineTimed, KO_LONG],
	['cyrillic-worded', worded, RU],
	['thai-worded', worded, TH],
	['cue-line-timed', lineTimed, CUE],
	['cue-worded', worded, CUE],
	['thai-line-timed', lineTimed, TH_UNSPACED],
	['thai-worded-unspaced', worded, TH_UNSPACED],
	['long-word', worded, LONG_WORD]
] as const;

export const WRAP_LINES = CASES.map(([name], i) => ({ name, start: 1 + i * 10 }));

export const WRAP_DOC: LyricsDoc = {
	language: 'en',
	words: [],
	lines: CASES.map(([, make, text], i) => make(1 + i * 10, text))
};
