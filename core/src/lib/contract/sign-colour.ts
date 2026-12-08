// One colour per song (#3960): a song's sign colour is a pure function of its id, so every screen, the TV and the
// phone in the singer's hand draw it the same, with nothing stored.

export const SIGNS = ['pink', 'cyan', 'orange', 'lilac'] as const;
export type SignColour = (typeof SIGNS)[number];

/** FNV-1a over the id's UTF-16 code units, folded to one of the four signs. Stable across processes and releases. */
export function signColourOf(id: string): SignColour {
	let h = 0x811c9dc5;
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
	return SIGNS[(h >>> 0) % SIGNS.length]!;
}
