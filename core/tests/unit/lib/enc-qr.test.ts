// ENC-DS-118 (02 C14): the phone QR path and the code as shown beside it.
import { expect, test } from 'bun:test';
import QRCode from 'qrcode';
import { qrShape, showCode } from '$lib/components/enc/qr/qr';

test('C14: one 1x1 square per dark module of the M-level matrix, cached by URL', () => {
	const url = 'http://encore.local/PINE42';
	const { size, data } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
	const shape = qrShape(url);
	expect(shape.size).toBe(size);
	expect(shape.d.match(/M/g)?.length).toBe(data.filter(Boolean).length);
	expect(shape.d.startsWith('M0 0h1v1h-1z')).toBe(true);
	expect(qrShape(url)).toBe(shape);
	expect(qrShape(`${url}/tv`).d).not.toBe(shape.d);
});

test('C14: a room code reads 4 letters, a space, 2 digits; a screen code is shown as given', () => {
	expect(showCode('PINE42')).toBe('PINE 42');
	expect(showCode('TV-2')).toBe('TV-2');
	expect(showCode('PINE4')).toBe('PINE4');
});
