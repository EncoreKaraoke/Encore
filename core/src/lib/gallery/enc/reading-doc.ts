// C11's `live-reading` case (#5492): a Chinese song whose reading fills with the words. Outside `lib/tv`, whose
// sources are plain ASCII (the TV-safe guard): these are lyrics the TV is fed, not signs it draws.
const chars = (start: number, ...words: string[]) =>
	words.map((word, i) => ({ word, start: start + i * 0.6, end: start + i * 0.6 + 0.5 }));

/** The first line carries the worker's slices, the second none (the TV makes its own: a comma and a Latin word), the
 *  third a reading that doesn't line up with its words, so it stays still. */
export const READING_DOC = {
	language: 'zh',
	lines: [
		{
			text: '我的情不移',
			words: chars(1, '我', '的', '情', '不', '移'),
			romanization: 'wǒ de qíng bù yí',
			readings: [
				[0, 2],
				[3, 5],
				[6, 10],
				[11, 13],
				[14, 16]
			]
		},
		{ text: '我爱你，baby', words: chars(5, '我', '爱', '你，', 'baby'), romanization: 'wǒ ài nǐ ， baby' },
		{ text: '月亮', words: chars(9, '月', '亮'), romanization: 'yuè liàng guāng' }
	]
};
