// The TV page's own random id, kept in its storage and sent as `screen=` on the TV socket, so core knows a reload
// that lost its `encore_tv` cookie but kept its storage is still the same screen (#1773, docs/SERVER.md#the-tv-seat).

const KEY = 'encore:tv:screen';
const SHAPE = /^[A-Za-z0-9_-]{22}$/;

/** The kept id, minted on first use, or afresh when `fresh` (core said another device sent this one, #1786). '' when
 *  storage is unavailable: the cookie alone names the screen then. */
export function tvScreenId(store?: Storage, fresh = false): string {
	try {
		const s = store ?? localStorage;
		const kept = s.getItem(KEY);
		if (!fresh && kept && SHAPE.test(kept)) return kept;
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		const id = btoa(String.fromCharCode(...bytes))
			.replace(/\+/g, '-')
			.replace(/\//g, '_')
			.replace(/=+$/, '');
		s.setItem(KEY, id);
		return id;
	} catch {
		return '';
	}
}
