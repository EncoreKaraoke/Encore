// C14: the QR as one SVG path of its dark modules, made once per URL. Drawn from qrcode's matrix rather than its SVG
// string, so the colours come from tokens (DS-01) and no {@html} is needed.
import QRCode from 'qrcode';

export const QUIET_ZONE = 4;

/** A QR block's words: `t.qr`, plus `added` for a block with a caption (a screen added, not a person joined). */
export interface QrWords {
	copy: string;
	copied: string;
	joined: string;
	added: string;
	making: string;
	expired: string;
	newCode: string;
	alt: (code: string) => string;
	expiredCode: (code: string) => string;
}

export interface QrShape {
	/** Modules per side, without the quiet zone. */
	size: number;
	d: string;
}

const cache = new Map<string, QrShape>();

export function qrShape(url: string): QrShape {
	let shape = cache.get(url);
	if (!shape) {
		const { size, data } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
		let d = '';
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`;
		shape = { size, d };
		cache.set(url, shape);
	}
	return shape;
}

/** A room code reads 4 letters, a space, 2 digits ("PINE42" -> "PINE 42"); a screen code ("TV-2") is shown as given. */
export const showCode = (code: string) =>
	/^[A-Z]{4}\d{2}$/.test(code) ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
