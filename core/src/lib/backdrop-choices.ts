// shim: legacy-adapter. Behind the lyrics on the old Settings pages: D-44's three `tvBehind` choices, until C-05
// replaces the screen. The old page's colours, darken and shapes went with their columns (D-44).
import type { TvBehind } from '$lib/contract';

export const BEHIND_CHOICES: readonly { id: TvBehind; label: string }[] = [
	{ id: 'beat', label: 'The beat' },
	{ id: 'one', label: 'One colour' },
	{ id: 'viz', label: 'Visualizer' }
];

export const behindLabel = (id: TvBehind): string => BEHIND_CHOICES.find((c) => c.id === id)?.label ?? id;
