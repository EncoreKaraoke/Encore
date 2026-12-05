// ENC-TVP-012: the TV's budgets, read from `core/tv-budgets.json` (04 §8, §8.1). Every leg takes its numbers from
// here, so a budget lives in one file the owner reviews.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ScreenRow {
	maxDom: number;
	maxLayers: number;
	maxAnimations: number;
	rafUsers: number;
}

export interface TvBudgets {
	bundle: { jsGzBytes: number; cssGzBytes: number; atlasBytes: number; atlasMaxPx: number };
	perf: {
		medianFps: number;
		p5Fps: number;
		frameGapMs: number;
		framesOverGap: number;
		longTaskMs: number;
		longTasks: number;
		/** A long task with less traced work than this is a host pause: noted, not failed (#3012). */
		hostPauseWorkMs: number;
		dom: number;
		layers: number;
	};
	damage: { pxOutsideExempt: number; timePaintsPerSec: number };
	overdraw: { maxViewports: number; largeLayerFraction: number };
	memory: { heapMb: number; heapGrowthMb: number; pageMb: number };
	latency: { firstLyricMs: number; dpadFocusMs: number };
	visualizer: { maxFps: number };
	live: { updatesPerSec: number; reactionsOnScreen: number };
	screens: Record<`T-${string}`, ScreenRow>;
}

/** The file, from the core directory both Playwright and Bun run in. */
export const TV_BUDGETS = JSON.parse(readFileSync(join(process.cwd(), 'tv-budgets.json'), 'utf8')) as TvBudgets;

/** A screen's §8.1 row as `tvBudget` takes it. */
export function screenBudget(id: `T-${string}`): { maxDom: number; maxLayers: number; maxAnimations: number } {
	const row = TV_BUDGETS.screens[id];
	if (!row) throw new Error(`tv-budgets.json has no row for ${id}`);
	return { maxDom: row.maxDom, maxLayers: row.maxLayers, maxAnimations: row.maxAnimations };
}
