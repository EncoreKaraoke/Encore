// A-16 Song-making rules (#2094): the bulk re-make row read off the preview. Pure, so the unit tests pin it.
import type { RemakeGroup } from '$lib/contract/admin-http';
import { t } from '$lib/copy/en-admin';

const b = t.admin.rules.bulk;

/** The row's label, how many songs, and which old model to send. One group names its model; several re-make every
 *  older model at once (`stemsModel: null`), and `models` lists each for the confirm (§4). A preview that failed
 *  (`null`) has no count. */
export function bulkRow(groups: RemakeGroup[] | null): {
	label: string;
	count: number | null;
	stemsModel: string | null;
	models: string[];
} {
	if (!groups) return { label: b.rowNone, count: null, stemsModel: null, models: [] };
	const count = groups.reduce((n, g) => n + g.count, 0);
	if (groups.length === 1)
		return { label: b.row(count, groups[0]!.oldModel.label), count, stemsModel: groups[0]!.oldModel.id, models: [] };
	const models = groups.map((g) => b.model(g.oldModel.label, g.count));
	return { label: count ? b.rowMany(count) : b.rowNone, count, stemsModel: null, models };
}

/** A-16 §5: whether a worker can take the re-makes now, so the confirm says nothing. A worker online is not enough:
 *  `blocked` names the job types none of the online workers can take, and a re-make is a separation. */
export function canTakeRemakes(workers: readonly { status: string }[], blocked: readonly string[]): boolean {
	return workers.some((w) => w.status !== 'offline' && w.status !== 'problem') && !blocked.includes('stems');
}
