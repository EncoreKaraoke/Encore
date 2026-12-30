// The fixture registry (01 §7.1, D-32, TVS-40): every `?at=` moment, `?state=` name and override the loader
// accepts. A name that is not here is refused with bad_request, so a spec cannot quietly invent one.
// shortcut: holds the names this loader applies so far; each screen task adds its own `?state=` names here.
import { ADMIN_STATES, type AdminState } from '$lib/admin/fixtures';
import { TV_EXTRA_KEYS, type TvExtrasMap } from '$lib/contract/tv-extras';

export const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
] as const;
export type Moment = (typeof MOMENTS)[number];

/** Each override and the values it takes (TVS-40 table, 01 §7.1 client and TV query overrides). */
export const OVERRIDES = {
	host: ['none', 'alex', 'me'],
	phase: ['warmup', 'peak', 'late'],
	offline: ['1'],
	maker: ['off'],
	storage: ['low'],
	/** C-02 §2: every room settings save fails (`PUT /api/room/settings` is a 500) while this room is served. */
	savefail: ['1'],
	/** `7`: theo's room the moment before Sam, its newest, came in (T-01's Someone joins, #2969). */
	people: ['0', '1', '7', '8', '50'],
	line: ['0', '1', '10', '200'],
	names: ['short1', 'long63', 'emoji', 'rtl', 'combining', 'max'],
	reactions: ['0', '30'],
	/** T-12: the reel this many cards in, half a second into that card, so a spec can show each in turn. */
	card: ['1', '2', '3', '4', '5', '6'],
	// D-47 `TvOverrides`: what the screen is (T-13, T-15). Both reach the fixture's TV snapshot.
	role: ['board', 'words'],
	screen: ['removed', 'too-many'],
	/** D-44 `tvBehind` for this fixture room (a fixture room keeps its own settings, so a phone's save never reaches it):
	 *  `viz` is T-04's visualizer band, live with `extras=beat-visualizer` (ENC-TVX-101). */
	behind: ['beat', 'one', 'viz'],
	/** D-44 `tvOnScreen.next` for this fixture room: `always` shows T-04's Up next all song, as a room can choose. The
	 *  states keep the default, near the end (DL-BLD-176). */
	next: ['always'],
	/** The room's Romanization (proposal 46, on by default) and Translation (proposal 49) switches, for T-04. */
	reading: ['off'],
	english: ['on']
} as const;
export type OverrideKey = keyof typeof OVERRIDES | 'drift' | 'extras' | 'clock';
export type Overrides = { [K in keyof typeof OVERRIDES]?: (typeof OVERRIDES)[K][number] } & {
	/** D-47: T-14's sync chip, ms (a whole number, as a string on the wire). */
	drift?: string;
	/** The time the room is built at, epoch ms: a page whose clock is pinned there reads a state's own times (an undo
	 *  window, a turn starting) as the moment's, not hours off (the parity pairs). */
	clock?: string;
	/** D-48 (AR-49): `all`, `none` or a comma list of TV extra keys; the effective map this fixture's TV gets. */
	extras?: string;
};

/** `?extras=`'s map: every known extra on or off (`all`, `none`), else the listed ones on; null for an unknown key. */
export function extrasOverride(value: string): TvExtrasMap | null {
	if (value === 'all' || value === 'none') return Object.fromEntries(TV_EXTRA_KEYS.map((k) => [k, value === 'all']));
	const keys = value.split(',');
	if (!keys.every((k) => (TV_EXTRA_KEYS as readonly string[]).includes(k))) return null;
	return Object.fromEntries(TV_EXTRA_KEYS.map((k) => [k, keys.includes(k)]));
}

/** Whether `value` is one `key` takes. */
export function isOverrideValue(key: OverrideKey, value: unknown): boolean {
	if (key === 'drift') return typeof value === 'string' && /^-?\d{1,6}$/.test(value);
	if (key === 'clock') return typeof value === 'string' && /^\d{13}$/.test(value);
	if (key === 'extras') return typeof value === 'string' && extrasOverride(value) !== null;
	return (OVERRIDES[key] as readonly unknown[]).includes(value);
}

/** `?state=` names; spellings the specs use for one state map to the same name. */
export const STATES = {
	/** H-03 §2: the party not started yet, with the server's own checks: `first` (also an admin state, below) has
	 *  Phones can join and Making new songs not ready; `first-soft` only Making new songs; `first-ready` none. */
	'first-soft': 'first-soft',
	/** At `arrive`, Sam has joined and isn't in line yet: the phone prototype with no `?at=` (#2839). At `doors`, Sam
	 *  joins the started room with nothing on, as the phone prototype's `?at=doors` (G-20 Empty). */
	joined: 'joined',
	'first-ready': 'first-ready',
	paused: 'paused',
	idle: 'idle',
	'lock-all': 'lock-all',
	'locked-all': 'lock-all',
	lockall: 'lock-all',
	/** C-24 (app.js `#locked/skip`): with no host yet, Alex holds the prototype's preset locks (Skip, Turns and TV
	 *  look). `host-quiet` is that with Alex's phone quiet, its locks lifting in the room's 5 min (`#locked/quiet`,
	 *  `startQuiet`). The prototype opens its locked sheet on load; the app has none (ENC-NGSET-008's toast). */
	'locked-skip': 'locked-skip',
	'host-quiet': 'host-quiet',
	/** C-23: the host has a hand-over to Priya waiting (`HostState.invite`); with `host=me`, the host is this phone. */
	'handover-pending': 'handover-pending',
	/** C-23 (app.js `#handto`): the prototype's Hand over host sheet; the app has none (ENC-NGSET-008: Make host is
	 *  on the person page), so the room and the page are unchanged. */
	'hand-over': 'hand-over',
	/** C-22: Take host? open over the page on load (with `host=alex`, someone else is host); the room is unchanged. */
	'take-host': 'take-host',
	/** C-25: the host (Alex with `host=alex`) has invited this phone to become host (`MeView.hostInvite`, D-40), 2 min
	 *  left, so Become host? opens on any (client) page; `-expired`, its time is up (the sheet's Expired view). */
	'become-host': 'become-host',
	'become-host-expired': 'become-host-expired',
	/** G-01: `/join/{code}`'s colour view on load, named Sam as the prototype's `#join-colour` seeds it. */
	'join-colour': 'join-colour',
	/** G-24: End song's confirm open over Singing on load (with `singing`); the room is unchanged. */
	'confirm-endsong': 'confirm-endsong',
	/** S-02: the page's `load` fails with a 500 (01 §7.1), so the error page renders in its place. */
	error: 'error',
	/** S-04: every page's HTTP-loaded data stays on the way (01 §7.1), so its skeleton and, after 5 s, the slow line show. */
	loading: 'loading',
	/** S-04-AT-08: this page's streamed lists come 2 s late, so its skeleton gives way to them in place. */
	late: 'late',
	/** G-06-AT-07: Search's online part stays on its way (the prototype's first 700 ms), so "Looking…" shows; the
	 *  library part answers. */
	'online-pending': 'online-pending',
	/** S-08: `/removed` as the removed phone sees it, with the host (else Alex) as who did it. */
	removed: 'removed',
	/** S-07: the night ended a moment ago by the host (else Alex), Undo still open; kept, this phone kept; by-me, this
	 *  phone ended it (Night saved). */
	ended: 'ended',
	'ended-kept': 'ended-kept',
	'ended-by-me': 'ended-by-me',
	/** G-03: `/join/{code}` as a phone the preview recognises (Sam, slot 2): Welcome back. */
	returning: 'returning',
	/** S-06: `/you` with the Leave confirm open; the page opens it on load, so the room is unchanged. */
	'confirm-leave': 'confirm-leave',
	/** G-37: the same for Log out and Delete history, this phone kept (their rows are a kept phone's); `kept` alone
	 *  shows those rows closed. */
	'confirm-logout': 'confirm-logout',
	'confirm-delhist': 'confirm-delhist',
	kept: 'kept',
	/** G-31 has login: kept, with a password set under this phone's name (G-32 saved). */
	login: 'login',
	/** G-29: this phone is the server admin (`MeView.isAdmin`), not the host. */
	'me-admin': 'me-admin',
	/** G-02: `/join` with the plate a failed Find leaves, read by the page; the room is unchanged. */
	'code-wrong': 'code-wrong',
	'code-expired': 'code-expired',
	/** G-01: `/join/[code]` held in Finding the party… or Still looking…, read by the page; the room is unchanged. */
	'join-finding': 'join-finding',
	'join-slow': 'join-slow',
	/** S-11 (01 §7.1): the served room is full, so its preview answers `full: true` and a join `409 room_full`. */
	'join-full': 'join-full',
	/** G-01 §5: the served room's preview answers `410 room_ended`, so `/join/[code]` shows Ended. */
	'join-ended': 'join-ended',
	/** G-33 No nights: this phone deleted its history (`#confirm/delhist` → Delete my history), so `/you/nights` has none. */
	'no-nights': 'no-nights',
	/** G-13 empty (new list): this phone just made "Go-tos" (G-14 Create), so `pl-new` heads its playlists, no songs. */
	'playlist-empty': 'playlist-empty',
	/** G-05 §5: Discover's shelves fail while the served room is (its error line); its other lists still load. */
	'ideas-error': 'ideas-error',
	/** G-12-AT-01: a first-time guest, so My playlists has none (its empty box). */
	'first-time': 'first-time',
	/** G-10-AT-09: Report a lyrics problem's Send fails, so the sheet shows Couldn't send. */
	'report-fail': 'report-fail',
	/** G-11-AT-07: too few songs for a surprise, so Discover hides Surprise me and `/surprise` says so. */
	'surprise-empty': 'surprise-empty',
	/** G-04: the login sheet with the plate a refused login leaves, read by the sheet; the room is unchanged. */
	'login-error': 'login-error',
	'login-locked': 'login-locked',
	/** S-09: the client layouts answer as a box still starting, so S-09 shows at the requested URL. */
	waking: 'waking',
	/** G-24: the phone's next turn is on stage in its intro (You're up); `-duet` with Priya joined; `partner-missing`
	 *  with her phone away. */
	'youre-up': 'youre-up',
	/** G-24: You're up with the key left at 0 and the guide set to Full on deck (#5232). */
	'youre-up-guide': 'youre-up-guide',
	'youre-up-duet': 'youre-up-duet',
	/** G-24-AT-17 (DL-OWN-22): the song already plays its 8 s lead-in, 1 s in, so You're up counts to its first line. */
	'youre-up-leadin': 'youre-up-leadin',
	/** G-24-AT-20 (d) (#5676): a 24 s lead-in, 1 s in, so You're up offers Skip intro. */
	'youre-up-leadin-long': 'youre-up-leadin-long',
	'partner-missing': 'partner-missing',
	/** G-24: the phone's next turn on stage, a minute in (Singing). */
	singing: 'singing',
	/** G-24: the phone's song just left the stage, cheered (`after-song`) or with nobody cheering (`after-song-none`);
	 *  `/turn` opens its after-song on load. */
	'after-song': 'after-song',
	'after-song-none': 'after-song-none',
	/** G-22: the phone's turn in the line is a duet with Priya joined; `out-of-line`, its turns stepped out (kept). */
	'waiting-duet': 'waiting-duet',
	'out-of-line': 'out-of-line',
	/** G-28: Priya asks this phone to sing Islands in the Stream with her (turn `t-priya`, 4th, about 12 min), the ask
	 *  running out in 2 minutes; `/duet/islands?invite=t-priya` answers it. */
	invite: 'invite',
	/** D-22 Last call on (ENC-NGW-005's `spot-lastcall`). */
	'last-call': 'last-call',
	/** C-10 Only you (`#people/empty`): this phone is the only one in the room, nobody away. For C-10 only: the line
	 *  and the stage still name the moment's other singers, whom no other screen would find. */
	'people-empty': 'people-empty',
	/** G-20 Mine (`#now/songs`, party.js's seed): this phone's Valerie, then Total Eclipse of the Heart, Superstition
	 *  and Zombie, which couldn't be got ready. */
	'mine-seed': 'mine-seed',
	/** #4739: mine-seed with Superstition and Zombie stepped out, Valerie and Total Eclipse still in the line. */
	'out-some': 'out-some',
	/** #5675 (G-20, T-02, T-13 round markers): the line is Sam's 5 songs only (Valerie, Toxic, Zombie, Hey Ya!,
	 *  Wonderwall). */
	'solo-5': 'solo-5',
	/** #5675: the line is Jo 3, Priya 1 and Sam 2 in mixed rounds (Dancing Queen, Shallow, Valerie, Rolling in the Deep,
	 *  Toxic, Africa), as the design's exploration draws it. */
	rounds: 'rounds',
	/** ENC-NGYOU-001 (AT-YOU-03): Jo, Priya, Alex, Kai and Sam three songs each, round by round; Sam's last is 15th. */
	'long-line': 'long-line',
	/** H-06 at `duet`: before the song on stage ends, so before Kai's song fails (party.js `failures`, `after: 'song'`):
	 *  Kai's turn is still being made, not picking another, as the phone prototype draws it. */
	'before-fail': 'before-fail',
	/** G-23 on the phone's next turn: I'm ready said; a duet with Priya joined; an open duet nobody claimed. */
	'deck-ready': 'deck-ready',
	/** ENC-NGW-004 (AT-W-11): G-23 with my next turn's song still being made (the band's "Getting <song> ready"). */
	'deck-prep': 'deck-prep',
	/** NG-037 (#5906): my next turn starts after the song on stage, 25 s from its end (`me.upAfter`, #6237). */
	'up-after': 'up-after',
	'deck-duet': 'deck-duet',
	'deck-open': 'deck-open',
	/** #4514: G-23 with the turn set two up, a key the box has made. */
	'deck-key-ready': 'deck-key-ready',
	/** #5792: G-23 with my song made but no guide mix, so its Guide is Off and greyed out (#5784). After
	 *  `youre-up`, the song on stage (#5826). */
	'deck-no-guide': 'deck-no-guide',
	/** #5645, with another state: the room's TV can't change the key (D-37 `tv:caps`); `key-two`, my turn set two up. */
	'key-off': 'key-off',
	'key-two': 'key-two',
	/** #5645, with another state: the TV can't change the key but the box makes it ahead; `key-unmade`, the key of my
	 *  song on stage, else of my next turn, came back unmade. */
	'key-made': 'key-made',
	'key-unmade': 'key-unmade',
	/** #5337-#5339: a duet from its joined partner's phone, Priya leading: on deck, waiting, singing, and You're up
	 *  with Priya's phone away; `-locked`, singing with Alex hosting and Playback locked. */
	'deck-duet-mate': 'deck-duet-mate',
	'waiting-duet-mate': 'waiting-duet-mate',
	'singing-duet-mate': 'singing-duet-mate',
	'singing-duet-mate-locked': 'singing-duet-mate-locked',
	'partner-missing-mate': 'partner-missing-mate',
	/** G-25: the phone's song failed on stage (`-has-next`: with Jolene, another ready song of its, in the line), or
	 *  `-yielded`: its turn waits first in the line, picking (D-11); `-retried`: so, with its one retry spent. */
	failed: 'failed',
	'failed-has-next': 'failed-has-next',
	'failed-yielded': 'failed-yielded',
	'failed-retried': 'failed-retried',
	/** S-10: any `(client)` page with Can't make songs open over it; the layout opens it on load (with `maker=off`). */
	cantmake: 'cantmake',
	/** G-14, G-36's door: sheets with no URL of their own, opened on load over the page (the layout, and Help for the
	 *  door). `new-list` is New playlist, Rename with `list=<id>`, song mode with `song=<mediaId>`; `admin-door` is over
	 *  `/you/help`. The room is unchanged. */
	'new-list': 'new-list',
	'admin-door': 'admin-door',
	/** G-35 §5's Can't buzz: `/profile` drawn as a phone with no `navigator.vibrate` would (the page reads the state);
	 *  the room is unchanged. */
	'no-buzz': 'no-buzz',
	/** G-17: `/playlists/<id>` with Delete playlist's confirm open (the page opens it on load); nothing is deleted. */
	'confirm-delpl': 'confirm-delpl',
	/** H-08: the server asks this phone, a minute before the night's phase changes on its own (peak to late, else to
	 *  peak); the prompt's toast shows on load from `me.phasePrompt`. */
	phaseask: 'phaseask',
	/** H-10: `/room` with Feature a crate open (the page opens it on load); the room is unchanged. */
	feature: 'feature',
	/** H-09: `/room` with End the night's confirm open (the page opens it on load); the room is unchanged. */
	'confirm-endnight': 'confirm-endnight',
	/** C-11, C-13, C-23, H-07: Remove from the room (C-11), Delete crate, Stop being host, and Remove `person=<id>`
	 *  from the room (H-07, from the line) open on load; the room is unchanged. */
	'confirm-rmguest': 'confirm-rmguest',
	'confirm-delcrate': 'confirm-delcrate',
	'confirm-stophost': 'confirm-stophost',
	'confirm-rmperson': 'confirm-rmperson',
	/** C-12-AT-06: the room has no crates, so C-12 offers the starters. */
	'crates-empty': 'crates-empty',
	/** G-05 §11 (#5294): Duets is featured with 2 ready songs, so the phase's crate leads Discover instead. */
	'crate-thin-featured': 'crate-thin-featured',
	/** G-08 (#5299): the Duets crate has no songs at all. */
	'crate-no-songs': 'crate-no-songs',
	/** T-01 at any moment: the party not started and nothing on stage, so the TV shows Attract (T-01 §2's crowds). */
	'T-01': 'T-01',
	/** T-01 (#2587): a newcomer just in; the box still starting; a new code with the old one struck; the room at its cap. */
	'T-01/joined': 'T-01/joined',
	'T-01/waiting': 'T-01/waiting',
	'T-01/expired': 'T-01/expired',
	'T-01/full': 'T-01/full',
	/** T-02 (ENC-TVL-602): between songs (the song on stage just ended, nobody up yet); with an open duet in the line, a
	 *  newcomer just in, or the next song on hold. */
	'T-02': 'T-02',
	'T-02/open': 'T-02/open',
	/** #5040: the open duet with a long name and song title. */
	'T-02/open-long': 'T-02/open-long',
	/** #5040 review: the same with 16 wide letters for the name, which clamps to its one line. */
	'T-02/open-wide': 'T-02/open-wide',
	'T-02/join': 'T-02/join',
	'T-02/held': 'T-02/held',
	/** T-02 (#2853, the prototype's `#T-02/empty`, `/notice`, `/nospace`): nobody in the line (Up for grabs); Alex just
	 *  took host and locked Skip, both notices up; the box nearly out of space. */
	'T-02/empty': 'T-02/empty',
	'T-02/notice': 'T-02/notice',
	/** T-02 (#4447): `/notice`, then a song taken out and a newcomer, so a notice and "+ 1 more" share the row. */
	'T-02/notices': 'T-02/notices',
	'T-02/nospace': 'T-02/nospace',
	/** T-02 (#1463): the next turn is a surprise, so the TV, like every viewer but its singer, gets the stand-in. */
	'T-02/surprise': 'T-02/surprise',
	/** T-06 (#2115): T-02 with its band up: the song on stage was just skipped by someone here, or couldn't play. */
	'T-06/skipped': 'T-06/skipped',
	'T-06/failed': 'T-06/failed',
	/** T-11 (#2121): between songs, someone asked for the night so far, so the TV shows its 10 s card with the moment's
	 *  recap (D-17). */
	'T-11': 'T-11',
	/** T-08 (#2118): someone on Ready for tonight played the test tone, and the room hasn't answered yet (D-13). */
	'T-08': 'T-08',
	/** T-03 (#2112): the first turn in the line takes the stage in its 5 s intro; `/duet` a duet (Bartholomew &
	 *  Anne-Marie at a crowd moment, else Priya & Mina), `/room` a room song, `/last` the night's last song. */
	'T-03': 'T-03',
	'T-03/duet': 'T-03/duet',
	'T-03/room': 'T-03/room',
	'T-03/last': 'T-03/last',
	/** T-03 §5 Calling (DL-BLD-315, #5161): T-03 with no phone of the singer's showing Start, so the TV calls them. */
	'T-03/calling': 'T-03/calling',
	/** T-03 test 11 (DL-OWN-22): the song's first line is 8 s in, so it plays from the intro's start; T-04 at 6 s. */
	'T-03/lead-in': 'T-03/lead-in',
	/** T-09 (#2119): the night just changed to that phase, between songs, so the TV shows its 8 s card (D-22). */
	'T-09/warmup': 'T-09/warmup',
	'T-09/peak': 'T-09/peak',
	'T-09/late': 'T-09/late',
	/** T-05 at any moment with a song on stage: that song is still being made (stems working); `/error`, its vocals
	 *  step failed; `/duet`, the song on stage is a duet's (the duet moment's, or a crowd's as T-04/duet's). */
	'T-05': 'T-05',
	'T-05/error': 'T-05/error',
	'T-05/duet': 'T-05/duet',
	/** T-10 (#2120): a crate was just featured, between songs, so the TV shows its 10 s card (D-09); `long` names it
	 *  at the 24-character cap. */
	'T-10': 'T-10',
	'T-10/long': 'T-10/long',
	/** T-04 (ENC-TVS-604): the moment's own song on stage, as it is (the prototype's `#T-04`); paused by the host (else
	 *  Alex), as `paused`; the last 20 s with someone next; no lyrics. */
	'T-04': 'T-04',
	'T-04/paused': 'paused',
	// The prototype's `#T-06/paused`: the same paused stage, its Paused band over it (01 §2's T-04 and T-06 pairs).
	'T-06/paused': 'paused',
	'T-04/soon': 'T-04/soon',
	'T-04/nolyrics': 'T-04/nolyrics',
	/** NEW-02 (AT-BE-11): the song on stage has no measured range, so Now has no Range row. */
	'NEW-02/norange': 'NEW-02/norange',
	/** T-04 AT-21 (TV-79, DL-BLD-182): line-timed lyrics, 40 % through a Latin line, or 30 % through a CJK one. */
	'T-04/line-timed': 'T-04/line-timed',
	'T-04/line-timed-cjk': 'T-04/line-timed-cjk',
	/** T-12 (#2122): the night was just ended (D-23), so the reel starts from the load; `end` is long past its last
	 *  card, on Thanks for singing; `private`, at the finale, Priya opted out of being named (OPEN-Q10). */
	'T-12': 'T-12',
	'T-12/end': 'T-12/end',
	'T-12/private': 'T-12/private',
	/** T-07: the room is unchanged; the `/tv` page reads it and holds its sound blocked until a press. */
	'T-07': 'T-07',
	/** T-04 slice 2: the singer has moved the key up 2 (the audio must follow, in tune). */
	'T-04/key-up': 'T-04/key-up',
	/** #5645: up 2 and made by a worker, so the stage plays the made file (a swap mid-song from `T-04`). */
	'T-04/key-made': 'T-04/key-made',
	/** T-04 slice 3: a top-mode notice mid-song (the host locked the room), live for its 5 s from the load. */
	'T-04/notice': 'T-04/notice',
	/** T-04's other prototype frames (#2876): a duet on stage (the duet moment's, or Bartholomew & Anne-Marie at a
	 *  crowd); a cheer wave just sent; an instrumental stretch. `slow` is the room as it is: the slow network is the
	 *  TV's own, its song's audio slow to come (a spec holds the route), and it shows Catching up. */
	'T-04/duet': 'T-04/duet',
	'T-04/wave': 'T-04/wave',
	'T-04/instrumental': 'T-04/instrumental',
	/** #5676 (T-04 AT-22): the song's lyrics have breaks; the playhead in its solo with 24 s left, at its 9.5 s break,
	 *  32 s from the end (the outro; with `T-04/soon` 15 s), or just after Jo skipped the solo. */
	'T-04/break': 'T-04/break',
	'T-04/break-short': 'T-04/break-short',
	'T-04/outro': 'T-04/outro',
	'T-04/skipped': 'T-04/skipped',
	'T-04/slow': 'T-04/slow',
	/** T-04 §8 (#5040): the song on stage has no tempo, so the band draws no beat dots. */
	'T-04/no-tempo': 'T-04/no-tempo',
	// 00-shell §7 (GAP-A10): the admin block. The admin page builds these itself ($lib/admin/fixtures); here they are
	// only accepted, and leave the room as it is, except `first`, H-03's first run of the same box (fixtures.ts).
	...(Object.fromEntries(ADMIN_STATES.map((s) => [s, s])) as { [S in AdminState]: S })
} as const;

export const isMoment = (v: unknown): v is Moment =>
	typeof v === 'string' && (MOMENTS as readonly string[]).includes(v);
export const isOverrideKey = (k: string): k is OverrideKey =>
	k === 'drift' || k === 'extras' || k === 'clock' || Object.hasOwn(OVERRIDES, k);
export const isStateName = (v: string): v is keyof typeof STATES => Object.hasOwn(STATES, v);
