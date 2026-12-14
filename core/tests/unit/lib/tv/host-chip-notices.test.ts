// DL-BLD-89 (#4447, #5271 nit 4): beside the host chip (T-01, T-02, T-03), the host's own notice of what the chip already
// says is left out: that they are host, or a lock the chip lists. Anyone else's notice, and a lock it doesn't list, stay.
import { expect, test } from 'bun:test';
import { ROOM_CONTROLS } from '$lib/contract/roles';
import { besideHostChip, chipLocks, everythingLocked } from '$lib/tv/notices/queue';
import type { PersonView, TvNoticeView } from '$lib/party/types';

const alex = { id: 'alex', firstName: 'Alex', slot: 1 } as unknown as PersonView;
const sam = { id: 'sam', firstName: 'Sam', slot: 2 } as unknown as PersonView;
const n = (id: string, key: string, by: PersonView, what?: string): TvNoticeView => ({
	id,
	key,
	by,
	...(what && { what }),
	at: '2026-12-10T22:00:00Z',
	expiresAt: '2026-12-10T22:00:05Z'
});

test("the host's notice of what the chip says goes; the rest stay", () => {
	const locks = [ROOM_CONTROLS[0]!];
	const list = [
		n('h', 'notice.host', alex),
		n('l', 'notice.lock', alex, locks[0]),
		n('o', 'notice.lock', alex, ROOM_CONTROLS[1]!),
		n('all', 'notice.lock', alex, 'all'),
		n('s', 'notice.host', sam),
		n('j', 'notice.join', alex)
	];
	expect(besideHostChip(list, alex, locks).map((x) => x.id)).toEqual(['o', 'all', 's', 'j']);
	// "Locked everything" repeats the chip only when every control is locked.
	expect(besideHostChip(list, alex, [...ROOM_CONTROLS]).map((x) => x.id)).toEqual(['s', 'j']);
	// No host chip: nothing goes.
	expect(besideHostChip(list, null, locks)).toHaveLength(list.length);
});

test('#5674: the chip ignores `sound` until its UI ships: nine switches on is still "Everything locked"', () => {
	const nine = ROOM_CONTROLS.filter((c) => c !== 'sound');
	expect(everythingLocked(nine)).toBe(true);
	expect(everythingLocked([...ROOM_CONTROLS])).toBe(true);
	expect(everythingLocked(nine.slice(1))).toBe(false);
	// A `sound` lock alone names nothing, so the chip shows no padlock and lists nothing.
	expect(chipLocks(['sound'])).toEqual([]);
	expect(chipLocks(['sound', 'skip'])).toEqual(['skip']);
	expect(besideHostChip([n('all', 'notice.lock', alex, 'all')], alex, nine)).toEqual([]);
});
