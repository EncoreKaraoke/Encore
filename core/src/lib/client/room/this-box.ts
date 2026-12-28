// ENC-NGSET-010 This box (settings.md §1 settings-box): what the admin's phone reads of the box, and the rows that are
// doors into the admin pages. Reads go through the admin routes, which check the session; the doors are pure, so the
// row order and their values are unit-tested.
import type { AdminSnapshot, Rules } from '$lib/contract';
import { t } from '$lib/copy';
import { api } from '$lib/party/api';

export type BoxRules = Rules;
export type BoxFacts = Pick<AdminSnapshot, 'box' | 'workers'>;

export const loadRules = () => api.get<Rules>('/api/admin/rules');
export const loadFacts = () => api.get<AdminSnapshot>('/api/admin/snapshot');

/** `PUT /api/admin/rules`: the rules as stored. A refusal throws, so the row rolls back (C-SET-01). */
export async function putRules(patch: Partial<Pick<Rules, 'perSinger' | 'upgrade'>>): Promise<Rules> {
	const res = await api.put<Rules>('/api/admin/rules', patch);
	if (!res.ok) throw res;
	return res.data;
}

/** Sign out every admin-key session, this phone's included (D-03). */
export const signOutEverywhere = async (): Promise<boolean> => (await api.delete('/api/admin/sessions')).ok;

export interface BoxDoor {
	label: string;
	href: string;
	value?: string;
}

/** The three door groups around the two rows that save in place (Processing at once, Remake songs at higher quality,
 *  which sit between the first and second). A value shows only once its read is in. */
export function boxDoorsOf(rules: Rules | null, facts: BoxFacts | null): [BoxDoor[], BoxDoor[], BoxDoor[]] {
	const k = t.room.box;
	const connected = facts ? facts.workers.filter((w) => w.status !== 'offline').length : null;
	return [
		[
			{ label: k.stems, href: '/admin/profile' },
			{ label: k.reader, href: '/admin/profile' },
			{ label: k.timing, href: '/admin/profile' },
			{ label: k.quality, href: '/admin/profile', value: rules?.upgradeModel.label }
		],
		[
			{ label: k.source, href: '/admin/sources' },
			{ label: k.workers, href: '/admin/workers', value: connected === null ? undefined : k.connected(connected) }
		],
		[
			{ label: k.join, href: '/admin/network', value: facts ? hostOf(facts.box.joinUrl) : undefined },
			{ label: k.library, href: '/admin/library' },
			{ label: k.accounts, href: '/admin/accounts' },
			{ label: k.stats, href: '/admin/metrics' },
			// The songs that failed, each opening its own Song making log (A-24).
			{ label: k.logs, href: '/admin/metrics#fails' }
		]
	];
}

/** The join address as the mock writes it, host and port; the URL itself when it can't be read. */
function hostOf(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}
