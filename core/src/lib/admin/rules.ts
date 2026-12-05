// A-16 Song-making rules (#2094): the bulk re-make row read off the preview. Pure, so the unit tests pin it.
import type { RemakeGroup } from '$lib/contract/admin-http';
import { t } from '$lib/copy/en-admin';

const b = t.admin.rules.bulk;

/** The row's label, how many songs, and which old model to send. One group names its model; several re-make every
 *  older model at once (`stemsModel: null`). A preview that failed (`null`) has no count. */
export function bulkRow(groups: RemakeGroup[] | null): {
	label: string;
	count: number | null;
	stemsModel: string | null;
} {
	if (!groups) return { label: b.rowNone, count: null, stemsModel: null };
	const count = groups.reduce((n, g) => n + g.count, 0);
	if (groups.length === 1)
		return { label: b.row(count, groups[0]!.oldModel.label), count, stemsModel: groups[0]!.oldModel.id };
	return { label: count ? b.rowMany(count) : b.rowNone, count, stemsModel: null };
}
