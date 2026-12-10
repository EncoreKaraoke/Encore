// C14 on the TV: the server's QR (`snapshot.room.qrSvg`, D-21) read back into its viewBox and module path, so the
// page draws it with its own tokens and no `qrcode` and no {@html} reach the /tv bundle (TVS §3, AR-06).

export interface TvQrShape {
	viewBox: string;
	d: string;
}

/** Null for anything that isn't the server's one-path QR SVG. */
export function qrOfSvg(svg: string): TvQrShape | null {
	const viewBox = /viewBox="(-?\d+ -?\d+ \d+ \d+)"/.exec(svg)?.[1];
	const d = /<path d="((?:M\d+ \d+h1v1h-1z)+)"/.exec(svg)?.[1];
	return viewBox && d ? { viewBox, d } : null;
}

/** The shape with at most `modules` of the server's quiet zone (its 4, `qrSvg`) left around the code: on a small plate
 *  the paper padding outside the viewBox is quiet zone too, so the squares can take the room. */
export function withQuiet(shape: TvQrShape, modules: number): TvQrShape {
	const [x, y, w, h] = shape.viewBox.split(' ').map(Number) as [number, number, number, number];
	const cut = Math.max(0, -x - modules);
	return { ...shape, viewBox: `${x + cut} ${y + cut} ${w - 2 * cut} ${h - 2 * cut}` };
}
