/*
 * THE TV'S MARKS, and only those (#1677). `TvIcon` reads this map, so /tv ships these paths and none of the
 * phone's. Those the phone also draws are COPIES of `./icons.ts`' entries, not imports: sharing a module between the two sets put it in a
 * chunk of its own that every phone route then paid for (+360 B gz on `/`). Keep each one equal to its twin there.
 */
export const TV_ICON_PATHS = {
	play: '<polygon points="6 3 20 12 6 21 6 3"/>',
	flame:
		'<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
	gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
	// The lobby's "Pick a song" (#1468).
	mic: '<path d="M12 19v3m7-12v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
	// TV-only, no phone twin: the room code's chip on the lobby and attract screens (#1468).
	hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
	// T-07 Tap for sound.
	volume: '<path d="M11 5 6 9H2v6h4l5 4V5ZM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>'
} as const;

export type TvIconName = keyof typeof TV_ICON_PATHS;
