// D-46 (A-11): re-make every song whose stems came from an older model than the box's upgrade model, grouped by that
// model for the preview, all queued in one request behind the songs people picked. See docs/SERVER.md#managing-the-library.
import {
	SEPARATOR_ENGINES,
	isQualityUpgrade,
	qualityRank,
	readyToSing,
	type Media,
	type ModelInfo,
	type RemakeGroup
} from '../../contract';

export interface StemsPair {
	engine: string;
	model: string;
}

const labelOf = (model: string) =>
	SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === model)?.label ?? model;

/** Each older model's songs, the largest group first; a song with no recorded model is left out (it can't be told). */
export function olderModelGroups(
	media: Iterable<Media>,
	target: StemsPair,
	d: { pending: (id: string) => boolean; downloaded: (model: string) => boolean }
): (RemakeGroup & { songs: Media[] })[] {
	const groups = new Map<string, { oldModel: ModelInfo; songs: Media[] }>();
	for (const m of media) {
		const sep = m.separator;
		if (!sep || d.pending(m.id) || !readyToSing(m) || !isQualityUpgrade(sep, target)) continue;
		let g = groups.get(sep.model);
		if (!g) {
			g = {
				oldModel: {
					id: sep.model,
					label: labelOf(sep.model),
					downloaded: d.downloaded(sep.model),
					rank: qualityRank(sep.engine, sep.model)
				},
				songs: []
			};
			groups.set(sep.model, g);
		}
		g.songs.push(m);
	}
	return [...groups.values()]
		.map((g) => ({ ...g, count: g.songs.length }))
		.sort((a, b) => b.count - a.count || a.oldModel.id.localeCompare(b.oldModel.id));
}
