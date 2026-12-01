/*
 * The icon set, as path data. NO CODEPOINT MAY BE SHIPPED AS AN ICON: several transport codepoints carry
 * `Emoji_Presentation=Yes`, so colour emoji is their Unicode default, and the text-presentation selector is honoured
 * unreliably on exactly those. INLINE PATHS AND NO DEPENDENCY, because this app is self-hosted and expected to work on
 * a LAN with no internet. Geometry is Lucide's (ISC licence; the text is in ./icons.LICENSE), a 24×24 grid with a
 * 2px stroke; values are the svg's INNER markup, and being compile-time constants with no interpolation is what makes
 * {@html} in Icon.svelte safe.
 */

export const ICON_PATHS = {
	prev: '<polygon points="19 20 9 12 19 4 19 20"/><path d="M5 19V5"/>',
	play: '<polygon points="6 3 20 12 6 21 6 3"/>',
	// Lucide `music-2`: a song row with no cover (#1465), so the empty square never reads as a play button.
	note: '<circle cx="8" cy="18" r="4"/><path d="M12 18V2l7 4"/>',
	pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
	next: '<polygon points="5 4 15 12 5 20 5 4"/><path d="M19 5v14"/>',
	/* RESTART, and it must NOT be drawn with `prev`: there is no previous-track concept in a rotation, so the skip-back
	   mark advertises something the app cannot do. Stroked rather than filled, which is why it is absent from SOLID_ICONS. */
	restart: '<path d="M3 12a9 9 0 1 0 9-9 9 9 0 0 0-6.36 2.64L3 8M3 3v5h5"/>',
	// Stroked, and filled by the strip's CSS once saved, so one path draws both states.
	heart:
		'<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',

	close: '<path d="M18 6 6 18M6 6l12 12"/>',
	grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',

	'arrow-left': '<path d="m12 19-7-7 7-7M19 12H5"/>',
	'arrow-right': '<path d="M5 12h14m-7-7 7 7-7 7"/>',
	'chevron-up': '<path d="m18 15-6-6-6 6"/>',
	'chevron-down': '<path d="m6 9 6 6 6-6"/>',
	'chevron-right': '<path d="m9 18 6-6-6-6"/>',

	check: '<path d="M20 6 9 17l-5-5"/>',
	plus: '<path d="M5 12h14M12 5v14"/>',
	minus: '<path d="M5 12h14"/>',

	/* Dots rather than an info or cog mark, for a positional reason: every surface here puts a round icon-only control in
	   the header's right column. Each circle sets `fill` ITSELF, because Icon.svelte's root declares `fill="none"`. */
	dots: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
	gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
	warning: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4m0 4h.01"/>',

	/* An emoji is the one mark whose appearance is NEVER yours: a different drawing on every platform, and a tofu box on
	   a browser with no emoji font — which is what a smart-TV browser can be. */
	mic: '<path d="M12 19v3m7-12v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
	sparkle:
		'<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0zM20 3v4m2-2h-4M4 17v2m1-1H3"/>',
	search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
	/* Books on a shelf, and deliberately NOT `mic`: the wordmark beside it is already a mic, so the two would read as
	   one brand cluster rather than a heading and a destination. Four bare bars survive 24px where a spined-book
	   drawing muddies. */
	library: '<path d="M4 4v16M8 8v12m4-14v14m4-14 4 14"/>',
	flame:
		'<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
	clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
	// The less-text marks (#1468): an info disclosure, this-phone-only, and the party Wi-Fi.
	info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4m0-4h.01"/>',
	phone: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
	wifi: '<path d="M12 20h.01M2 8.82a15 15 0 0 1 20 0M5 12.86a10 10 0 0 1 14 0m-10.5 3.57a5 5 0 0 1 7 0"/>',
	// Songs' Manage marks (#1468): Sort & filter, a Delete that can't run yet, and edit.
	filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>',
	lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
	pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
	// A surprise song (#1463): the Sing key, the Queue chip and the stand-in's mark.
	gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
	// The People page (proposal 50).
	users:
		'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
	// The join screen (#1468): the TV's QR beside the code boxes. Its swatch's edit mark is `pencil` above.
	qr: '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3m5 0v.01M12 7v3a2 2 0 0 1-2 2H7m-4 0h.01M12 3h.01M12 16v.01M16 12h1m4 0v.01M12 21v-1"/>',
	// The Screens page (#1468): the TV plays the sound, a copy is quiet.
	volume: '<path d="M11 5 6 9H2v6h4l5 4V5ZM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>',
	muted: '<path d="M11 5 6 9H2v6h4l5 4V5ZM22 9l-6 6M16 9l6 6"/>'
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** Marks drawn as solid shapes. Fill must be OPT-IN per mark rather than applied to every rect and polygon: `pause` is
 * two filled bars, but `mic` uses a rect for its capsule and filling it turns the microphone into a blob. */
export const SOLID_ICONS: readonly IconName[] = ['prev', 'play', 'pause', 'next'];
