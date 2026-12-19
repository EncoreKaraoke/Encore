// #5737: the TV lyric shape corpus. Lyric lines in the shapes a real library holds, written here rather than copied
// from songs: each script, each kind of timing (word times, a line's span only, an authored caption cue with its own
// line breaks), with and without a romanized reading. `shapeDoc` puts one shape on every line of a turn's LyricDoc,
// at that doc's own times, so whichever line is on stage is the shape.
import type { LyricDoc } from '$lib/contract';

type Timing = 'word' | 'line';

export interface LyricShape {
	name: string;
	text: string;
	timing: Timing;
	/** The line's reading in Latin letters (proposal 46): only on a non-Latin line, the only kind that draws one. */
	reading?: string;
}

const SCRIPTS = {
	latin: 'We sang it loud under the paper lanterns until the morning light came up over the harbour',
	'latin-short': 'Sing it loud tonight',
	'long-word': `We sang ${'la'.repeat(30)} until the morning`,
	japanese: '夜空に光る星たちと、今夜も一緒に歌おう、朝が来るまでずっと踊ろう',
	chinese: '月亮代表我的心，你问我爱你有多深，我爱你有几分，我的情也真',
	thai: 'เราร้องเพลงด้วยกันตลอดทั้งคืนจนถึงเช้าวันใหม่ที่สดใส',
	hangul: '우리는 밤새도록 함께 노래를 부르며 춤을 추었지 그 노래 다시 또 노래하자 우리 모두 함께',
	'mixed-ko': '우리는 밤새도록 Supercalifragilisticexpialidocious 노래를 함께 불렀지',
	'mixed-ja': '今夜は Starlight Parade で踊ろう、朝まで一緒に Singing all night long'
} as const;

/** Authored caption cues: two or three lines in one cue, each line its own row or rows (#5656). A short first line
 *  puts the break far from where an even split falls, so only the break itself can end a row there. */
const CUES = {
	'latin-cue2': 'Oh\nwe sang it loud until the dawn',
	'latin-cue3': 'We sang it loud\nunder the paper lanterns\nuntil the morning came',
	'hangul-cue2': '우리는 밤새도록 함께 노래를 부르며\n춤을 추었지 그 노래 다시 또',
	'japanese-cue2': '夜空に\n光る星たちと一緒に歌おう',
	'thai-cue2': 'เรา\nร้องเพลง ด้วยกัน ทั้งคืน จนเช้า'
} as const;

const READINGS: Record<string, string> = {
	japanese: 'yozora ni hikaru hoshitachi to, kon’ya mo issho ni utaou, asa ga kuru made zutto odorou',
	chinese: 'yuèliàng dàibiǎo wǒ de xīn, nǐ wèn wǒ ài nǐ yǒu duō shēn, wǒ ài nǐ yǒu jǐ fēn, wǒ de qíng yě zhēn',
	thai: 'rao rong phleng duai kan talot thang khuen chon thueng chao wan mai thi sotsai',
	hangul:
		'urineun bamsaedorok hamkke noraereul bureumyeo chumeul chueotji geu norae dasi tto noraehaja uri modu hamkke',
	'mixed-ko': 'urineun bamsaedorok Supercalifragilisticexpialidocious noraereul hamkke bulleotji',
	'hangul-cue2': 'urineun bamsaedorok hamkke noraereul bureumyeo chumeul chueotji geu norae dasi tto'
};

const TIMINGS: Timing[] = ['word', 'line'];

export const LYRIC_SHAPES: LyricShape[] = [
	...Object.entries({ ...SCRIPTS, ...CUES }).flatMap(([name, text]) =>
		TIMINGS.map((timing) => ({ name: `${name}-${timing}`, text, timing }))
	),
	...Object.entries(READINGS).flatMap(([name, reading]) =>
		TIMINGS.map((timing) => ({
			name: `${name}-${timing}-reading`,
			text: { ...SCRIPTS, ...CUES }[name as keyof typeof SCRIPTS]!,
			timing,
			reading
		}))
	)
];

/** Han and kana are sung a character at a time, as the worker times them; every other script by its spaced words
 *  (an unspaced Thai line is then one word, as #5655's case is). */
const CJK = '\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}、-〿！-｠';
/** One CJK character, or a run of anything else (a Latin word inside a CJK one stays one word). */
const UNIT = new RegExp(`[${CJK}]|[^${CJK}]+`, 'gu');
const wordsOf = (text: string): string[] => text.split(/\s+/).flatMap((w) => w.match(UNIT) ?? []);

/** `doc` with every line given `shape`'s text, words and reading, at the line's own times. */
export function shapeDoc(doc: LyricDoc, shape: LyricShape): LyricDoc {
	const words = wordsOf(shape.text);
	return {
		...doc,
		lines: doc.lines.map((l) => {
			const step = (l.endMs - l.startMs) / words.length;
			return {
				...l,
				text: shape.text,
				words:
					shape.timing === 'line'
						? []
						: words.map((text, k) => ({ startMs: l.startMs + k * step, endMs: l.startMs + (k + 0.9) * step, text })),
				...(shape.reading && { romanization: shape.reading })
			};
		})
	};
}
