// shim: legacy-adapter. The old /tv page paints a background style, colour, dim and visualizer, which D-44 folds into
// `tvBehind`; deleted with the old TV (ENC-TVC-090). Apart from legacy-adapter.ts so /tv never loads the phone shims.
// shortcut: the old TV draws the beat (the default) as its old Black and no late-night dim (`tvDimLate`), so a room's
// TV looks as it did; the D-21 TV draws both from `room.patch { settings }`.
import { DEFAULT_STAGE_COLOR, type TvBackgroundStyle, type TvBehind, type TvVisualizerId } from '../contract';

export interface LegacyBackdrop {
	style: TvBackgroundStyle;
	color: string;
	dim: number;
	visualizer: TvVisualizerId;
}

const STYLE: Record<TvBehind, TvBackgroundStyle> = { beat: 'off', one: 'solid', viz: 'song' };

/** Beat is Black, one colour the stage colour, and the visualizer Song colours' Glow. */
export function legacyBackdrop(behind: TvBehind): LegacyBackdrop {
	return { style: STYLE[behind], color: DEFAULT_STAGE_COLOR, dim: 0, visualizer: 'glow' };
}
