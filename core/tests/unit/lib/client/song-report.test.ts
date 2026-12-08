import { expect, test } from 'bun:test';
import { kindOf, reportBody, sentFrom } from '$lib/client/song/report';
import { t } from '$lib/copy';

// ENC-SONG-110 (G-10 §7, §8, D-29): Report a lyrics problem's pure parts.

test('G-10-AT-09: "Wrong song or version" goes as wrong-song; the rest as named', () => {
	expect(kindOf('version')).toBe('wrong-song');
	expect(kindOf('words')).toBe('words');
	expect(kindOf('timing')).toBe('timing');
	expect(kindOf('other')).toBe('other');
});

test('G-10 §11: the note is trimmed, and left out when only spaces', () => {
	expect(reportBody('version', '  line 2 says hole  ')).toEqual({ kind: 'wrong-song', note: 'line 2 says hole' });
	expect(reportBody('words', '   ')).toEqual({ kind: 'words' });
});

test('#3632: the line the guest was on goes trimmed, and is left out when there is none', () => {
	expect(reportBody('timing', '', '  Every light is on  ')).toEqual({ kind: 'timing', line: 'Every light is on' });
	expect(reportBody('words', 'x', null)).toEqual({ kind: 'words', note: 'x' });
	expect(reportBody('words', '', ' ')).toEqual({ kind: 'words' });
});

test('G-10 §7: ok and 409 duplicate read as sent; anything else failed', () => {
	expect(sentFrom({ ok: true, data: {} })).toBe(true);
	expect(sentFrom({ ok: false, code: 'duplicate', retryable: false })).toBe(true);
	for (const code of ['bad_request', 'not_joined', 'not_found', 'rate_limited', 'internal', 'network'] as const)
		expect(sentFrom({ ok: false, code, retryable: false } as never)).toBe(false);
});

test('G-10 §8: the report copy', () => {
	expect(t.song.report.pickFirst).toBe("Pick what's wrong first.");
	expect(t.song.report.sentTitle).toBe('Sent to the admin');
	expect(t.song.report.reason.version).toBe('Wrong song or version');
});
