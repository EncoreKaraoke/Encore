// Song colours' five shapes, as PURE functions of the frame. The component owns only the loop.
//
// THE BRIGHTNESS BOUND: every colour MUST come from `stageHueToHex` (lightness pinned to STAGE_BG_L, accent2 guard
// applied) or from the song's palette, which the worker maps into the same tier, because a raw hsl()/rgb() value is
// how a stage backdrop becomes the brightest thing behind the reel.
//
// Deliberately absent: spectrum bars and oscilloscopes. The envelope is loudness and onsets, not a spectrum.
import { stageHueToHex, type TvVisualizerId } from '$lib/contract';

/** Structural rather than the DOM interface, so a test can pass a stub. Every method added is one a fake must provide. */
export interface VizContext {
	fillStyle: string | CanvasGradient | CanvasPattern;
	strokeStyle: string | CanvasGradient | CanvasPattern;
	lineWidth: number;
	globalAlpha: number;
	fillRect(x: number, y: number, w: number, h: number): void;
	beginPath(): void;
	moveTo(x: number, y: number): void;
	lineTo(x: number, y: number): void;
	arc(x: number, y: number, r: number, a0: number, a1: number): void;
	stroke(): void;
	fill(): void;
	createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
}

export interface VizFrame {
	/** The song's position in seconds, on the lyrics' clock. The ONLY time source — renderers must be pure in it. */
	t: number;
	/** Room hue (0–359), the colours of a song with no palette, through `stageHueToHex`. */
	hue: number;
	/** Backing-store width in px (already reduced — see VisualizerStage). */
	w: number;
	/** Backing-store height in px. */
	h: number;
	/** 0..1, the song's envelope at `t` (`swellAt`). */
	swell?: number;
	/** The song's three stage-tier colours, or null to derive them from `hue`. */
	palette?: readonly string[] | null;
}

/** A second hue a fixed angle from the room's, still inside the stage bound. */
function shifted(hue: number, deg: number): string {
	return stageHueToHex(hue + deg);
}

/** Colour `k` of three: the song's own, else the room hue and two neighbours. */
function colour(f: VizFrame, k: 0 | 1 | 2, deg: number): string {
	return f.palette?.[k] ?? (k === 0 ? stageHueToHex(f.hue) : shifted(f.hue, deg));
}

/**
 * Every renderer starts here, so a dropped frame or a resize cannot streak and no renderer depends on the accumulated
 * history of the frames before it.
 */
function clear(ctx: VizContext, f: VizFrame): void {
	ctx.globalAlpha = 1;
	ctx.fillStyle = '#000';
	ctx.fillRect(0, 0, f.w, f.h);
}

/** Every shape brightens with the song's swell; with no envelope it draws as it always did. */
function lift(f: VizFrame): number {
	return 0.7 + 0.3 * (f.swell ?? 1);
}

/** Three soft glows that drift slowly and swell on the beat: one radial gradient each, so three fills a frame. */
export function drawGlow(ctx: VizContext, f: VizFrame): void {
	clear(ctx, f);
	const s = f.swell ?? 0.5;
	const r = Math.max(1, Math.min(f.w, f.h) * (0.55 + 0.2 * s));
	for (const k of [0, 1, 2] as const) {
		const x = f.w * (0.25 + 0.25 * k + 0.06 * Math.sin(f.t * 0.11 + k * 2.1));
		const y = f.h * (0.45 + 0.12 * Math.sin(f.t * 0.07 + k * 1.7));
		const g = ctx.createRadialGradient(x, y, 0, x, y, r);
		g.addColorStop(0, colour(f, k, k * 60));
		g.addColorStop(1, 'transparent');
		ctx.fillStyle = g;
		ctx.globalAlpha = 0.55 + 0.45 * s;
		ctx.fillRect(0, 0, f.w, f.h);
	}
	ctx.globalAlpha = 1;
}

/** Summed sinusoids on a coarse grid. Filled cells, not per-pixel `ImageData`, which is far too slow at 1080p. */
export function drawPlasma(ctx: VizContext, f: VizFrame): void {
	clear(ctx, f);
	// ~24 effective px after the CSS upscale. Doubling this reads as hard blocks, not a soft field.
	const cell = 12;
	const cols = Math.ceil(f.w / cell);
	const rows = Math.ceil(f.h / cell);
	const warm = colour(f, 0, 0);
	const cool = colour(f, 1, 55);
	const up = lift(f);
	for (let cy = 0; cy < rows; cy++) {
		for (let cx = 0; cx < cols; cx++) {
			const x = cx / Math.max(1, cols);
			const y = cy / Math.max(1, rows);
			// Slow enough to read as drifting rather than flickering.
			const v = Math.sin(x * 6 + f.t * 0.6) + Math.sin(y * 5 - f.t * 0.45) + Math.sin((x + y) * 4 + f.t * 0.3);
			const n = (v + 3) / 6; // → 0..1
			ctx.globalAlpha = (0.25 + n * 0.75) * up;
			ctx.fillStyle = n > 0.5 ? warm : cool;
			ctx.fillRect(cx * cell, cy * cell, cell, cell);
		}
	}
	ctx.globalAlpha = 1;
}

/** Deterministic per-star pseudo-random in 0..1. No Math.random: a renderer must be pure in `t`. */
function starRand(i: number, salt: number): number {
	const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
	return v - Math.floor(v);
}

/** Each star's depth is `t` modulo its own cycle, so the field needs no accumulated per-frame state. */
export function drawStarfield(ctx: VizContext, f: VizFrame): void {
	clear(ctx, f);
	const cx = f.w / 2;
	const cy = f.h / 2;
	// Density and size are the only levers for reading as a FIELD rather than stray dots, because the stage tier caps
	// brightness. Below ~200 on a 640x360 backing store it stops reading as a field.
	const count = 320;
	const near = colour(f, 0, 0);
	const far = colour(f, 1, 40);
	const up = lift(f);
	for (let i = 0; i < count; i++) {
		const ang = starRand(i, 1) * Math.PI * 2;
		const speed = 0.35 + starRand(i, 2) * 0.5;
		const cycle = 6 / speed;
		const depth = ((f.t + starRand(i, 3) * cycle) % cycle) / cycle; // 0 far → 1 near
		const spread = starRand(i, 4) * 0.5 + 0.5;
		const r = depth * depth * Math.max(f.w, f.h) * 0.75 * spread;
		const x = cx + Math.cos(ang) * r;
		const y = cy + Math.sin(ang) * r;
		if (x < 0 || y < 0 || x > f.w || y > f.h) continue;
		ctx.globalAlpha = (0.25 + depth * 0.75) * up;
		ctx.fillStyle = depth > 0.6 ? near : far;
		const size = 1.5 + depth * 4.5;
		ctx.fillRect(x - size / 2, y - size / 2, size, size);
	}
	ctx.globalAlpha = 1;
}

/** Two ring systems at slightly different periods, so the interference walks. Stroked circles: cheap, hard-edged. */
export function drawMoire(ctx: VizContext, f: VizFrame): void {
	clear(ctx, f);
	const maxR = Math.hypot(f.w, f.h) / 2;
	const centres: Array<[number, number, number]> = [
		[f.w * 0.38, f.h * 0.45, 1],
		[f.w * 0.62, f.h * 0.55, -1]
	];
	ctx.lineWidth = 2;
	for (const [cx, cy, dir] of centres) {
		ctx.strokeStyle = dir > 0 ? colour(f, 0, 0) : colour(f, 1, 50);
		const step = 26;
		const phase = (((f.t * 18 * dir) % step) + step) % step;
		for (let r = phase; r < maxR; r += step) {
			ctx.globalAlpha = (0.25 + 0.35 * (1 - r / maxR)) * lift(f);
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.stroke();
		}
	}
	ctx.globalAlpha = 1;
}

/** A Lissajous figure whose frequency ratio drifts, so the curve never settles. */
export function drawLissajous(ctx: VizContext, f: VizFrame): void {
	clear(ctx, f);
	const cx = f.w / 2;
	const cy = f.h / 2;
	const ax = f.w * 0.36;
	const ay = f.h * 0.36;
	const ratio = 2 + Math.sin(f.t * 0.08) * 1.5;
	const phase = f.t * 0.5;
	ctx.lineWidth = 2;
	for (const layer of [0, 1, 2] as const) {
		ctx.strokeStyle = colour(f, layer, 30 * layer);
		ctx.globalAlpha = (0.7 - layer * 0.2) * lift(f);
		ctx.beginPath();
		const steps = 240;
		const lag = layer * 0.35;
		for (let i = 0; i <= steps; i++) {
			const u = (i / steps) * Math.PI * 2;
			const x = cx + Math.sin(u * 3 + phase - lag) * ax;
			const y = cy + Math.sin(u * ratio + phase * 0.7 - lag) * ay;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.stroke();
	}
	ctx.globalAlpha = 1;
}

/** `Record<TvVisualizerId, …>` on purpose: adding an id to TV_VISUALIZERS with no renderer is a compile error. */
export const VISUALIZER_RENDERERS: Record<TvVisualizerId, (ctx: VizContext, f: VizFrame) => void> = {
	glow: drawGlow,
	plasma: drawPlasma,
	starfield: drawStarfield,
	moire: drawMoire,
	lissajous: drawLissajous
};
