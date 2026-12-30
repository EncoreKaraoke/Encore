// The write-behind durability layer: the hot path reads in-memory authoritative state, hydrated on boot and persisted async. See docs/SERVER.md#schema-and-migrations.

import {
	sqliteTable,
	text,
	integer,
	real,
	uniqueIndex,
	index,
	check,
	primaryKey,
	type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { ASR_ENGINES } from '../../contract/core/events';
import { ENTRY_STATUSES } from '../../contract/core/types';

// #5429: a column naming a participant or a person, with its foreign key, so the database keeps every link and a
// delete says per column what happens to the row: `cascade` takes it, `set null` keeps it naming nobody. Delete me
// is the person's delete and a guest prune the participant's (docs/SERVER.md#schema-and-migrations).
// Typed by hand: `rooms` and `participants` point at each other, which TypeScript can't infer through.
const participantRef = (name: string, onDelete: 'cascade' | 'set null') =>
	text(name).references((): AnySQLiteColumn => participants.id, { onDelete });
const personRef = (name: string, onDelete: 'cascade' | 'set null' = 'set null') =>
	text(name).references(() => people.id, { onDelete });
// #5429: a column naming a song. Removing the song takes the row with it.
const mediaRef = (name: string) => text(name).references(() => media.id, { onDelete: 'cascade' });
// #5429: a column naming the room a row belongs to. Removing the room takes the row with it.
const roomRef = (name: string) => text(name).references((): AnySQLiteColumn => rooms.id, { onDelete: 'cascade' });
// #5429: a column naming the night a row belongs to. Removing the night takes the row with it.
const nightRef = (name: string) => text(name).references((): AnySQLiteColumn => nights.id, { onDelete: 'cascade' });

export const rooms = sqliteTable(
	'rooms',
	{
		id: text('id').primaryKey(),
		// UNIQUE, so a lookup by code resolves to exactly one room; the writer retries on a collision rather than minting two indistinguishable rooms.
		code: text('code').notNull(),
		createdAt: integer('created_at').notNull(),
		// The screen holding the room's TV seat: a hash of its `encore_tv` cookie, so a restart hands the seat back.
		tvSeat: text('tv_seat'),
		// The room's TV (the same hash), which takes the seat back from a stand-in; kept so a restart knows it (#4136).
		roomTv: text('room_tv'),
		// D-19: the code expires after 12 h with nobody here (OD-15); every sweep with someone here pushes this on.
		codeExpiresAt: integer('code_expires_at'),
		// The code a rotation replaced: a join with it is `410 code_expired`, and the TV shows it struck until `_until`.
		previousCode: text('previous_code'),
		previousCodeUntil: integer('previous_code_until'),
		// D-02: the opt-in host is the singer session (the phone) that took it; null = no host.
		hostSingerId: participantRef('host_singer_id', 'set null'),
		hostSince: integer('host_since'),
		// D-40 Lock everything, a flag: `room_locks` keeps the single locks under it.
		hostLockAll: integer('host_lock_all', { mode: 'boolean' }).notNull().default(false),
		// D-09 the featured crate, first on every phone and the TV. `featured_by` is the singer who featured it by
		// hand; null with a crate set means the night's phase featured it (DL-BLD-56).
		featuredCrateId: text('featured_crate_id'),
		featuredBy: participantRef('featured_by', 'set null'),
		featuredAt: integer('featured_at'),
		// #6231: a built-in shelf featured by hand, first on every phone's home; null is none.
		featuredShelf: text('featured_shelf')
		// The night going on (its phase, Start the party, End the night, One more song) is on its `nights` row (#5429).
	},
	(t) => ({ codeIdx: uniqueIndex('rooms_code_idx').on(t.code) })
);

// D-40 (#5429): one row per control the host locked; taking host locks none, and the host's release takes them all.
export const roomLocks = sqliteTable(
	'room_locks',
	{
		roomId: roomRef('room_id').notNull(),
		control: text('control').notNull()
	},
	(t) => ({ pk: primaryKey({ columns: [t.roomId, t.control] }) })
);

// #6222: one row per control the host lets one person use through a lock (`skip`, `sound`). They end with the host
// (a stop, a hand-over, a take-over) and with the person (Leave, a removal, their delete).
export const roomGrants = sqliteTable(
	'room_grants',
	{
		roomId: roomRef('room_id').notNull(),
		singerId: participantRef('singer_id', 'cascade').notNull(),
		control: text('control').notNull()
	},
	(t) => ({ pk: primaryKey({ columns: [t.roomId, t.singerId, t.control] }) })
);

// D-13/D-14: who hid a check for the room tonight ("Skip for tonight"), and who asked the admin about it. `*_by` is the
// participant, null for nobody (their delete blanks it); `*_at` alone says the stamp is there. A row goes when its check
// reports ready, so a problem that clears and comes back shows again.
export const roomCheckState = sqliteTable(
	'room_check_state',
	{
		roomId: roomRef('room_id').notNull(),
		checkId: text('check_id').notNull(),
		hiddenBy: participantRef('hidden_by', 'set null'),
		hiddenAt: integer('hidden_at'),
		askedBy: participantRef('asked_by', 'set null'),
		askedAt: integer('asked_at')
	},
	(t) => ({ pk: primaryKey({ columns: [t.roomId, t.checkId] }) })
);

// D-02 (the table D-40's hand-over uses): an invite to take over as host. status: pending|accepted|declined|expired|cancelled.
export const hostInvites = sqliteTable(
	'host_invites',
	{
		id: text('id').primaryKey(),
		roomId: roomRef('room_id').notNull(),
		// The host who handed over; null when the room had none (a plain invite to take it).
		fromSingerId: participantRef('from_singer_id', 'set null'),
		// Who sent it, host or not: what the invitee's sheet names and who hears the answer (D-40). Either one's
		// delete takes the invite.
		askedBy: participantRef('asked_by', 'cascade').notNull(),
		toSingerId: participantRef('to_singer_id', 'cascade').notNull(),
		createdAt: integer('created_at').notNull(),
		expiresAt: integer('expires_at').notNull(),
		status: text('status').notNull().default('pending')
	},
	(t) => ({
		roomIdx: index('host_invites_room_idx').on(t.roomId, t.status),
		statusKnown: check(
			'host_invites_status',
			sql`${t.status} IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')`
		)
	})
);

// D-40 Ask the host: when each person last asked about each control (or 'host'), for the 2-minute cooldown, and for
// 'host' the takeover after it (#6162). `cancelled`: the asker took a 'host' ask back; the cooldown stays, the takeover
// goes.
export const hostAsks = sqliteTable(
	'host_asks',
	{
		roomId: roomRef('room_id').notNull(),
		singerId: participantRef('singer_id', 'cascade').notNull(),
		control: text('control').notNull(),
		at: integer('at').notNull(),
		cancelled: integer('cancelled', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => ({ pk: primaryKey({ columns: [t.roomId, t.singerId, t.control] }) })
);

// One phone's place in one room (#5429): the wire `Singer`. A kept person's nights point at their `people` row.
export const participants = sqliteTable(
	'participants',
	{
		id: text('id').primaryKey(),
		displayName: text('display_name').notNull(),
		// The singer's colour, one of the 10 slots (D-27). Anyone may share one: a name always shows beside it (R9).
		slot: integer('slot').notNull(),
		// SHA-256 hex of the `encore_singer` cookie, never the cookie itself: a copied DB file must not be a set of logins.
		sessionToken: text('session_token').notNull(),
		joinedAt: integer('joined_at').notNull(),
		// NULL means "has not sung", distinct from 0, which sorts ahead of everyone who has. Here and not in `plays`, which deliberately carries no singer id.
		lastSungAt: integer('last_sung_at'),
		// Scopes the roster to a room: ordering, presence and rotation all read only THIS room's singers. Minted from the room `doJoin` resolved, NEVER read from a cookie.
		roomId: text('room_id')
			.notNull()
			.references(() => rooms.id, { onDelete: 'cascade' }),
		// The kept person this night belongs to; NULL for a guest. Server-side only, never on the wire. Deleting the
		// person leaves the night a guest's.
		personId: text('person_id').references(() => people.id, { onDelete: 'set null' })
	},
	(t) => ({
		// The auth lookup key on every authed request. UNIQUE prevents a token collision mapping two singers to one session.
		sessionTokenIdx: uniqueIndex('participants_session_token_idx').on(t.sessionToken),
		roomIdx: index('participants_room_idx').on(t.roomId),
		personIdx: index('participants_person_idx').on(t.personId),
		slotRange: check('participants_slot_range', sql`${t.slot} BETWEEN 1 AND 10`)
	})
);

// Someone who tapped Keep me. See docs/SERVER.md#kept-people.
export const people = sqliteTable(
	'people',
	{
		id: text('id').primaryKey(),
		displayName: text('display_name').notNull(),
		slot: integer('slot').notNull(),
		createdAt: integer('created_at').notNull()
	},
	(t) => ({ slotRange: check('people_slot_range', sql`${t.slot} BETWEEN 1 AND 10`) })
);

// A phone a person is kept on, keyed by the SHA-256 hex of its `encore_device` cookie.
export const personDevices = sqliteTable(
	'person_devices',
	{
		id: text('id').primaryKey(),
		personId: personRef('person_id', 'cascade').notNull(),
		tokenHash: text('token_hash').notNull(),
		createdAt: integer('created_at').notNull(),
		lastSeenAt: integer('last_seen_at').notNull(),
		// The token before the last rotation, still accepted until the new one is first used or this time passes,
		// so a lost response cannot un-keep the phone. See docs/SERVER.md#kept-people.
		prevTokenHash: text('prev_token_hash'),
		prevValidUntil: integer('prev_valid_until'),
		// The new token is sha256(salt:previous token), so a grace use can be answered with it without storing it.
		rotationSalt: text('rotation_salt')
	},
	(t) => ({
		tokenIdx: uniqueIndex('person_devices_token_idx').on(t.tokenHash),
		personIdx: index('person_devices_person_idx').on(t.personId)
	})
);

// An optional username and password on a kept person (proposal 30 v2). See docs/SERVER.md#saved-accounts.
export const personLogins = sqliteTable(
	'person_logins',
	{
		personId: personRef('person_id', 'cascade').primaryKey(),
		// Lower-cased on the way in, so the unique index is case-insensitive.
		username: text('username').notNull(),
		// The argon2id PHC string, parameters included.
		passwordHash: text('password_hash').notNull(),
		failedCount: integer('failed_count').notNull().default(0),
		lockedUntil: integer('locked_until'),
		resetCodeHash: text('reset_code_hash'),
		resetExpiresAt: integer('reset_expires_at'),
		// Unlocks the Server settings when this login's phone is used, as the admin key does. Only a key holder sets it.
		admin: integer('admin', { mode: 'boolean' }).notNull().default(false),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	(t) => ({ usernameIdx: uniqueIndex('person_logins_username_idx').on(t.username) })
);

// A browser signed in with the admin key, keyed by the SHA-256 hex of its `encore_admin` cookie (D-03).
// See docs/SERVER.md#the-host-key.
export const adminSessions = sqliteTable('admin_sessions', {
	tokenHash: text('token_hash').primaryKey(),
	createdAt: integer('created_at').notNull(),
	expiresAt: integer('expires_at').notNull()
});

// D-46: an account merge waiting out its 10 s Undo window (A-18). `payload` is what the merge needs to run
// (`{ into }`); `status` goes pending -> applied, or undone. A pending row a restart left is applied at boot.
export const accountMerges = sqliteTable(
	'account_merges',
	{
		id: text('id').primaryKey(),
		personId: text('person_id').notNull(),
		intoPersonId: text('into_person_id').notNull(),
		payload: text('payload').notNull(),
		createdAt: integer('created_at').notNull(),
		appliesAt: integer('applies_at').notNull(),
		status: text('status').notNull().default('pending')
	},
	(t) => ({
		personIdx: index('account_merges_person_idx').on(t.personId, t.status),
		statusKnown: check('account_merges_status', sql`${t.status} IN ('pending', 'applied', 'undone')`)
	})
);

export const media = sqliteTable('media', {
	id: text('id').primaryKey(),
	// Plain TEXT with no SQL CHECK, so widening this enum needs no migration.
	source: text('source', { enum: ['youtube', 'local', 'spotify'] }).notNull(),
	sourceRef: text('source_ref').notNull(),
	title: text('title').notNull(),
	artist: text('artist'),
	durationSec: integer('duration_sec').notNull(),
	thumbnail: text('thumbnail'),
	// DISPLAY ONLY, never an input to ranking, dedupe or any gate. NULL means "never learned one", which renders as no chip rather than "0 views".
	viewCount: integer('view_count'),
	// NULL on rows predating the gate, read as "done if a lyrics artifact already exists", so an existing library is not stranded unsingable on upgrade.
	lyricsStatus: text('lyrics_status', { enum: ['none', 'queued', 'ready'] }),
	stemStatus: text('stem_status', { enum: ['none', 'queued', 'ready'] })
		.notNull()
		.default('none'),
	// The download a fetch job kept, so later stages read it rather than download the song again. NULL on a library file and on rows fetched before downloads were kept, which download as they always did.
	originalRef: text('original_ref'),
	// Its size at fetch: a kept file of any other size (empty, truncated) is not trusted, and the watch URL is used.
	originalBytes: integer('original_bytes'),
	// SEPARATE from source_ref, which must stay the song's immutable origin identity — what search dedupes on.
	instrumentalRef: text('instrumental_ref'),
	// Nullable: absent means no guide, either never separated or came back silent.
	vocalsRef: text('vocals_ref'),
	// Both stems in ONE 4-channel file, so the TV plays through a single element: two would be two clocks that cannot be sample-locked from script. Nullable with meaningful null — no mix falls back to the legacy two-element path, so no backfill is required.
	guideMixRef: text('guide_mix_ref'),
	// The keys made ahead for queued singers (MadeKeys as JSON, #4514). One column: nothing queries inside it.
	madeKeys: text('made_keys'),
	// One column, not a table: nothing queries inside it. NULL means the job has not run and the gate reads still-processing; an all-nulls profile INSIDE the JSON means analysis ran and found nothing, a FINISHED song. Losing that distinction strands a silent-vocal song forever.
	songProfile: text('song_profile'),
	lyricsRef: text('lyrics_ref'),
	// Every text source's document, with its provenance (LyricsCandidate[] as JSON).
	lyricsCandidates: text('lyrics_candidates'),
	// NULL means no override, and ranking decides.
	lyricsOverrideRef: text('lyrics_override_ref'),
	// No file on disk holds this text until the worker writes it, so a restart between enqueue and dispatch needs it to re-derive the align job's params.
	lyricsOverrideText: text('lyrics_override_text'),
	// The host's lyrics-fix rev, so a restart keeps the stale-save check.
	lyricsEditRev: integer('lyrics_edit_rev'),
	// The host's whole-song lyrics nudge.
	lyricsOffsetMs: integer('lyrics_offset_ms'),
	// Grouping by raw `artist` is useless, since that column holds the UPLOADER. NULL on a low-confidence parse: a heading is never a lie.
	artistCanonical: text('artist_canonical'),
	// Browse tolerates the raw title but a lyrics lookup cannot: LRCLIB matches on track_name, so the raw title misses even when the artist is right.
	titleCanonical: text('title_canonical'),
	// Distinguishes RECORDINGS, not spellings: a provider holds a separate record per version, and the full billing is the ranking signal that picks the right one.
	artistCredit: text('artist_credit'),
	// Persisted so the never-regress rule can tell a restart an artist was CITED rather than guessed, and a later `medium` annotation cannot overwrite it.
	mbid: text('mbid'),
	annotationSource: text('annotation_source'),
	annotationConfidence: text('annotation_confidence'),
	album: text('album'),
	year: integer('year'),
	// The stems engine and model this song was made with (#3884): the D-46 remake and the upgrade guard read them.
	separatorEngine: text('separator_engine'),
	separatorModel: text('separator_model'),
	// How each name field was obtained (FieldProvenance per field, as JSON), so a re-parse never undoes a citation or the host's rename.
	provenance: text('provenance'),
	// The source's own title and uploader as first seen, which a rename or a search refresh leaves alone. Set on insert only.
	rawTitle: text('raw_title'),
	rawUploader: text('raw_uploader'),
	language: text('language'),
	// The library's own facts about the song, which `Media` does not carry: set on insert, then only by their own writers.
	addedAt: integer('added_at')
		.notNull()
		.$defaultFn(() => Date.now()),
	fetchedAt: integer('fetched_at')
		.notNull()
		.$defaultFn(() => Date.now()),
	// The lifetime total retention's LRU reads; `plays` answers WHEN.
	playCount: integer('play_count').notNull().default(0),
	lastPlayedAt: integer('last_played_at'),
	// The host's Keep: retention never evicts the song, and a delete is refused.
	kept: integer('kept', { mode: 'boolean' }).notNull().default(false)
});

/** ONE table rather than a column per taxonomy, so every browse query has the same shape and adding "decade" later needs no migration. */
export const mediaTags = sqliteTable(
	'media_tags',
	{
		mediaId: mediaRef('media_id').notNull(),
		kind: text('kind', { enum: ['genre', 'tag', 'mood'] }).notNull(),
		value: text('value').notNull()
	},
	(t) => ({
		byKindValue: index('media_tags_kind_value_idx').on(t.kind, t.value),
		byMedia: index('media_tags_media_idx').on(t.mediaId),
		// a song cannot carry the same tag twice
		uniq: uniqueIndex('media_tags_unique_idx').on(t.mediaId, t.kind, t.value)
	})
);

/** The host's earlier lyrics states, oldest first by `seq`, for Undo (docs/SERVER.md#lyrics-fixes). */
export const mediaLyricsEdits = sqliteTable(
	'media_lyrics_edits',
	{
		seq: integer('seq').primaryKey({ autoIncrement: true }),
		mediaId: mediaRef('media_id').notNull(),
		rev: integer('rev').notNull(),
		// When this state was replaced.
		at: integer('at').notNull(),
		ref: text('ref'),
		text: text('text')
	},
	(t) => ({ byMedia: index('media_lyrics_edits_media_idx').on(t.mediaId, t.seq) })
);

/** The host's "They're different": one row each way, so either song's rows alone keep the pair apart. */
export const mediaNotSame = sqliteTable(
	'media_not_same',
	{
		mediaId: mediaRef('media_id').notNull(),
		otherId: mediaRef('other_id').notNull()
	},
	(t) => ({ pk: primaryKey({ columns: [t.mediaId, t.otherId] }) })
);

export const queueEntries = sqliteTable(
	'queue_entries',
	{
		id: text('id').primaryKey(), // client-minted ULID
		mediaId: mediaRef('media_id').notNull(),
		// No foreign key on this table's singers, nor on `playback_state.paused_by`: both are the in-memory queue's
		// snapshot, written whole every flush, so the live queue keeps its singers (Delete me unlinks a singer holding a
		// turn, and the guest prune passes over one) and a key here would only fail a flush.
		singerId: text('singer_id').notNull(),
		status: text('status', { enum: ENTRY_STATUSES }).notNull().default('queued'),
		rotationSeq: integer('rotation_seq').notNull(),
		addedAt: integer('added_at').notNull(),
		// The on-deck preset (QueueEntry.keyShift/guideLevel/deferred). NOT NULL with the reset's own values as
		// defaults, so a hydrated row reads exactly like an entry nobody touched.
		keyShift: integer('key_shift').notNull().default(0),
		guideLevel: real('guide_level'),
		deferred: integer('deferred', { mode: 'boolean' }).notNull().default(false),
		// QueueEntry.retries (D-11): at the limit Try again is gone, across a restart too.
		retries: integer('retries').notNull().default(0),
		// QueueEntry.forRoom ("Everyone's up", proposal 41): a label on a singer's own turn, kept across a restart.
		forRoom: integer('for_room', { mode: 'boolean' }).notNull().default(false),
		// QueueEntry.surprise (#1463): the song stays hidden from the room across a restart too.
		surprise: integer('surprise', { mode: 'boolean' }).notNull().default(false),
		// QueueEntry.ready and .outAt (D-37): I'm ready, and stepped out of the line (null = in it), across a restart.
		ready: integer('ready', { mode: 'boolean' }).notNull().default(false),
		outAt: integer('out_at'),
		// QueueEntry.partnerId and .duet (D-07): who sings it with the singer, and the ask still open for one.
		partnerSingerId: text('partner_singer_id'),
		duetState: text('duet_state', { enum: ['invited', 'open', 'joined'] }),
		duetTo: text('duet_to'),
		duetExpiresAt: integer('duet_expires_at'),
		// `duet.ask` (#4515): the pending ask is `duet_to`'s own, so the singer answers it.
		duetAsked: integer('duet_asked', { mode: 'boolean' }).notNull().default(false),
		// Scopes the queue and its rotation to a room, so the write-behind sink and boot-hydrate both touch only THIS room's rows and two rooms hold independent queues.
		roomId: roomRef('room_id').notNull()
	},
	(t) => ({
		roomIdx: index('queue_entries_room_idx').on(t.roomId),
		outIdx: index('queue_entries_out_idx').on(t.roomId, t.outAt),
		byMedia: index('queue_entries_media_idx').on(t.mediaId)
	})
);

// KEYED BY ROOM, one row minted alongside rooms.id, so concurrent parties hold independent playback.
export const playbackState = sqliteTable('playback_state', {
	roomId: roomRef('room_id').primaryKey(),
	currentEntryId: text('current_entry_id'),
	positionSec: integer('position_sec').notNull().default(0),
	// When the saved position was true (ms), if the TV's report of the song playing on set it; null is "at boot". A TV
	// playing on through a restart is then told where its song is now, not sent back to the saved second (#4192).
	positionAt: integer('position_at'),
	isPlaying: integer('is_playing', { mode: 'boolean' }).notNull().default(false),
	keyShift: integer('key_shift').notNull().default(0), // semitones
	// Per-song TV background override; NULLABLE means "use the room default" — a real resting value, not a missing one.
	background: text('background', { enum: ['off', 'song', 'video', 'pictures', 'gradient', 'singer', 'solid'] }),
	// REAL, not integer, which would round every level to 0 or 1. NULL means "inherit the room default", distinct from 0, "explicitly off".
	guideLevel: real('guide_level'),
	// The song on stage waits to start until then (ms): its intro (D-37) or a failed song's hold (D-11). Kept so a
	// restart inside the wait still starts it (#4087); null otherwise.
	introUntil: integer('intro_until'),
	heldUntilMs: integer('held_until_ms'),
	// D-05: the singer whose pause holds the song on stage, so "Paused by Jo" outlives a restart (#4147); null otherwise.
	pausedBy: text('paused_by'),
	// #5674: the singer who set the song on stage's key or guide; null for the turn's own preset.
	keyBy: text('key_by'),
	guideBy: text('guide_by')
});

// A single-row table, because these govern processes EVERYONE shares: authoritative room state, not a per-phone preference. normalizeGlobalSettings() gates writes so a bad payload cannot persist. The model settings are `model_profile`'s (D-15).
export const globalSettings = sqliteTable('global_settings', {
	id: text('id').primaryKey().default('singleton'),
	// '' = not declared, falling back to ENCORE_PUBLIC_ORIGIN then the request. Stored rather than env-only, because the TV's own URL is often unreachable from a phone.
	joinOrigin: text('join_origin').notNull().default(''),
	// 0 = uncapped. Global, because the right number is a function of the worker fleet.
	maxProcessesPerSinger: integer('max_processes_per_singer').notNull().default(10),
	// D-18: most phones in one party, 0 = no cap; `ENCORE_MAX_PHONES` overrides it.
	maxPhones: integer('max_phones').notNull().default(20),
	// Proposal 31's "Save music videos": off, so nobody stores video they didn't ask for. Its switch and the worker's read land in PR 4.
	saveMusicVideos: integer('save_music_videos', { mode: 'boolean' }).notNull().default(false),
	// D-49: JSON `BannedSong[]`, the admin's bans only (the built-in one is a constant); null = [].
	bannedSongs: text('banned_songs'),
	// D-49: JSON `string[]`, the headline pool; null = DEFAULT_SHAME_PHRASES.
	shamePhrases: text('shame_phrases'),
	// D-49 (#3583): the admin let the built-in ban (Sweet Caroline) through; off, it stays banned.
	builtinBanAllowed: integer('builtin_ban_allowed', { mode: 'boolean' }).notNull().default(false),
	// D-48: JSON `TvExtraState[]`, the box's TV extras; null, or a key missing from it, = that extra off.
	tvExtras: text('tv_extras'),
	// A-14 (#4899): the last https proxy address saved, kept once another is picked so it stays a choice; '' = none.
	proxyOrigin: text('proxy_origin').notNull().default(''),
	// #6103: JSON `string[]`, the outside-list providers an admin turned on; null, or an id missing from it, = off.
	listsOn: text('lists_on')
});

// Keyed by room, so multi-room is a row rather than a migration. The quality ceiling moved to `model_profile` (D-31).
export const roomSettings = sqliteTable('room_settings', {
	roomId: roomRef('room_id').primaryKey(),
	// Enum-constrained at the column, so a hand-edited DB cannot name an algorithm that does not exist.
	queueOrder: text('queue_order', { enum: ['fair', 'fcfs', 'shuffle', 'least-recently-sung', 'manual'] })
		.notNull()
		.default('fair'),
	// D-44's `tvOnScreen.progress`: the bottom bar or none.
	tvProgressStyle: text('tv_progress_style', { enum: ['edge', 'off'] })
		.notNull()
		.default('edge'),
	// D-44: what the TV draws behind the words, and whether it dims at late night.
	tvBehind: text('tv_behind', { enum: ['beat', 'one', 'viz'] })
		.notNull()
		.default('beat'),
	tvDimLate: integer('tv_dim_late', { mode: 'boolean' }).notNull().default(true),
	// D-44's `tvOnScreen`: the Next pill, the corner QR and the room code.
	tvNextMode: text('tv_next_mode', { enum: ['end', 'always', 'off'] })
		.notNull()
		.default('end'),
	tvQrMode: text('tv_qr_mode', { enum: ['between', 'always', 'off'] })
		.notNull()
		.default('between'),
	tvCodeShown: integer('tv_code_shown', { mode: 'boolean' }).notNull().default(true),
	// Enum-constrained like tv_progress_style, so a hand-edited DB cannot smuggle in a style the renderer has no branch for.
	lyricsBall: text('lyrics_ball', { enum: ['bounce', 'steady', 'underline', 'off'] })
		.notNull()
		.default('off'),
	lyricsHighlight: text('lyrics_highlight', { enum: ['word', 'line', 'off'] })
		.notNull()
		.default('word'),
	// 40, not 0: the DISPLAY lead BT.1359's asymmetric tolerance is fitted on (`DEFAULT_LYRICS_LEAD_MS`).
	lyricsLeadMs: integer('lyrics_lead_ms').notNull().default(40),
	// `lyrics_scale_pct` is a PERCENT of the computed distance-based scale, never a size — see DEFAULT_LYRICS_SCALE_PCT.
	lyricsScalePct: integer('lyrics_scale_pct').notNull().default(100),
	// D-44's defaults, the sign face and one line each side (C-04 §7, #2714); the old /tv draws them too.
	lyricsFont: text('lyrics_font', { enum: ['system', 'grotesk', 'serif', 'mono', 'sign'] })
		.notNull()
		.default('sign'),
	lyricsCase: text('lyrics_case', { enum: ['natural', 'upper', 'lower'] })
		.notNull()
		.default('natural'),
	// ON by default (proposal 46): the line only ever shows under a lyric with non-Latin letters.
	lyricsRomanization: integer('lyrics_romanization', { mode: 'boolean' }).notNull().default(true),
	// OFF by default (proposal 49): the host turns the English on.
	lyricsTranslation: integer('lyrics_translation', { mode: 'boolean' }).notNull().default(false),
	lyricsLinesBefore: integer('lyrics_lines_before').notNull().default(1),
	// One behind, two ahead: T-04's owner decision, D-44's `lines: '2'` (#2558).
	lyricsLinesAfter: integer('lyrics_lines_after').notNull().default(2),
	// REAL for the same reason as playback_state's. 0.35 is the guide's "low", the room default D-43 names.
	guideLevelDefault: real('guide_level_default').notNull().default(0.35),
	// Applies after the socket drops AND the last pending song leaves the queue. 0 = no grace. 5 is D-43's default.
	presenceGraceMinutes: integer('presence_grace_minutes').notNull().default(5),
	// NOT NULL default true: reactions ship ON, so an existing room upgrades to having them.
	tvReactions: integer('tv_reactions', { mode: 'boolean' }).notNull().default(true),
	// NOT NULL default true: Up for grabs ships ON, so an existing room upgrades to having it.
	upForGrabs: integer('up_for_grabs', { mode: 'boolean' }).notNull().default(true),
	// NOT NULL default 'everyone' (#1571): anyone in the room can skip, as before the setting existed.
	whoCanSkip: text('who_can_skip', { enum: ['everyone', 'singer'] })
		.notNull()
		.default('everyone'),
	// The You're-up countdown (D-31, OD-08); 0 = tap only.
	autoStartSec: integer('auto_start_sec').notNull().default(5),
	// #5161: how long the TV calls a singer with no Start before the song plays.
	callWaitSec: integer('call_wait_sec').notNull().default(5),
	// D-43, NG-073: songs a guest may have waiting, 1-20; null = No limit.
	songsPerGuest: integer('songs_per_guest').default(10),
	audioOutput: text('audio_output', { enum: ['tv', 'soundbar', 'box'] })
		.notNull()
		.default('tv'),
	// D-22's phase times, minutes after local midnight; late may pass 1440 (after midnight). 22:00 and 00:30 (R27).
	phasePeakAt: integer('phase_peak_at').notNull().default(1320),
	phaseLateAt: integer('phase_late_at').notNull().default(1470),
	// #6103: JSON `ListShelves`, the outside shelves Discover shows; a value `isListShelves` refuses reads as the default.
	listShelves: text('list_shelves').notNull().default('{"kinds":["editorial","chart"],"regions":[],"tags":[]}')
});

export const jobs = sqliteTable(
	'jobs',
	{
		id: text('id').primaryKey(),
		mediaId: mediaRef('media_id').notNull(),
		// Defaulted to '' rather than nullable, so a pre-column row reads as "no process recorded" instead of forcing a null check at every call site.
		processingId: text('processing_id').notNull().default(''),
		// NULLABLE: an internal caller imposes no cap. See docs/SERVER.md#idempotency-and-the-process-cap.
		singerId: participantRef('singer_id', 'set null'),
		jobType: text('job_type', {
			enum: ['fetch', 'stems', 'align', 'stems-upgrade', 'stems-remake', 'align-remake', 'shift']
		}).notNull(),
		status: text('status', {
			enum: ['queued', 'assigned', 'running', 'ready', 'failed', 'canceled']
		})
			.notNull()
			.default('queued'),
		priority: integer('priority').notNull().default(0),
		attempts: integer('attempts').notNull().default(0),
		maxAttempts: integer('max_attempts').notNull().default(3),
		workerId: text('worker_id'),
		stage: text('stage'),
		progressPct: integer('progress_pct').notNull().default(0),
		etaSec: integer('eta_sec'),
		error: text('error'), // last failure message; surfaced to the singer's phone on terminal failure (§10)
		leaseExpiresAt: integer('lease_expires_at'),
		// A remake the admin asked to run a given way (D-15 B9): only on this worker, and on this stems pair or
		// aligner. NULL is the profile's, on whichever worker routing picks.
		pinWorkerId: text('pin_worker_id'),
		pinEngine: text('pin_engine'),
		pinModel: text('pin_model'),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	// At most ONE live job per (mediaId, jobType). PARTIAL, excluding failed/canceled, so a song can be re-processed — enforced by the DB even if a dispatch race slips past the application check.
	(t) => ({
		liveJobIdx: uniqueIndex('jobs_live_media_type_idx')
			.on(t.mediaId, t.jobType)
			.where(sql`${t.status} NOT IN ('failed', 'canceled')`),
		// Whole-table, as `lastChainJob` must see failed jobs and so cannot use the partial live-job index (#3907).
		byMediaTypeUpdated: index('jobs_media_type_updated_idx').on(t.mediaId, t.jobType, t.updatedAt),
		// The process cap's count, and the lookup a participant's delete makes for its foreign key (#5423).
		bySinger: index('jobs_singer_idx').on(t.singerId)
	})
);

/** A re-separation that finished while its song was singing, held until the turn ends: the worker's `job:complete`,
 *  kept so a restart during the hold still swaps it in. Its own table, as `jobs` mirrors the wire `Job`. See
 *  docs/SERVER.md#managing-the-library ("Never a swap mid-song"). */
export const heldCompletions = sqliteTable(
	'held_completions',
	{
		jobId: text('job_id').primaryKey(),
		mediaId: mediaRef('media_id').notNull(),
		message: text('message').notNull(),
		heldAt: integer('held_at').notNull()
	},
	(t) => ({ byMedia: index('held_completions_media_idx').on(t.mediaId) })
);

// Every worker that has said hello (D-15 B1), so the admin still sees it offline after a restart.
export const workers = sqliteTable('workers', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	firstSeen: integer('first_seen').notNull(),
	lastSeen: integer('last_seen').notNull(),
	// The shape-checked hello (`SavedHello`): never the OS hostname (DL-OWN-09).
	lastHello: text('last_hello').notNull(),
	// Per-worker overrides of the model profile (D-15 B2), `ModelOverrides` as JSON.
	settings: text('settings').notNull().default('{}'),
	// D-46 Forget: hidden at once, the row deleted 10 s later; Restore clears it, keeping the overrides.
	forgottenAt: integer('forgotten_at')
});

// D-46: a Needs-you item the admin marked seen (A-06), by item id; Undo deletes the row within 10 s of `seen_at`.
export const needsYouSeen = sqliteTable('needs_you_seen', {
	itemId: text('item_id').primaryKey(),
	seenAt: integer('seen_at').notNull(),
	seenBy: participantRef('seen_by', 'set null')
});

// The model profile (D-15 B2): one row, `id = 'default'`, the `ModelProfile` JSON every worker uses unless its own
// overrides change it. Seeded from DEFAULT_MODEL_PROFILE on a fresh database (DL-BLD-37).
export const modelProfile = sqliteTable('model_profile', {
	id: text('id').primaryKey().default('default'),
	profile: text('profile').notNull()
});

/** ONE ROW PER ATTEMPT, and deliberately NOT unique on anything but `id`: a second attempt is a second row. See docs/SERVER.md#the-attempt-ledger for why it is a second table. */
export const jobAttempts = sqliteTable(
	'job_attempts',
	{
		id: text('id').primaryKey(),
		jobId: text('job_id').notNull(),
		mediaId: mediaRef('media_id').notNull(),
		processingId: text('processing_id').notNull(),
		jobType: text('job_type', {
			enum: ['fetch', 'stems', 'align', 'stems-upgrade', 'stems-remake', 'align-remake', 'shift']
		}).notNull(),
		attempt: integer('attempt').notNull().default(1),
		workerId: text('worker_id'),
		// Nullable past `enqueued_at`, because each records a moment that may never arrive: a job never picked up has no start, and writing 0 would invent work.
		enqueuedAt: integer('enqueued_at').notNull(),
		assignedAt: integer('assigned_at'),
		startedAt: integer('started_at'),
		finishedAt: integer('finished_at'),
		// NULL outcome = the attempt is still in flight. At most one such row per job_id.
		outcome: text('outcome', { enum: ['ready', 'failed', 'canceled', 'abandoned'] }),
		error: text('error'),
		// Per attempt, because these resolve from operator-editable settings at dispatch and cannot be re-derived afterwards.
		engine: text('engine'),
		model: text('model'),
		backend: text('backend'),
		device: text('device'),
		threads: integer('threads'),
		asrModel: text('asr_model'),
		syncMode: text('sync_mode'),
		// An align job's English bundle (D-15 B5): what was asked at assignment, then what the worker ran.
		aligner: text('aligner'),
		// Snapshotted song length, so every cost can be reported as a rate rather than raw seconds.
		audioSec: integer('audio_sec'),
		// The split the core's own clocks cannot see. One JSON column, not a table: nothing queries inside it.
		stages: text('stages'),
		// Read whole to explain one attempt, never queried inside — the same reasoning as `stages`.
		selection: text('selection'),
		// The worker's own decision trail: which text was tried, which knob was varied, and why each attempt
		// was rejected. One JSON column for the same reason as `stages` — nothing queries inside it, and it is
		// the answer to "why did this job publish THESE lyrics" weeks later, which no counter can give.
		trail: text('trail'),
		// Why an align job published no lyrics, when the worker says (`LYRICS_NOTES`), for the song page.
		lyricsNote: text('lyrics_note'),
		// The rest of the worker's boot profile, and which of it was set by hand (`attemptHandSet`).
		concurrency: integer('concurrency'),
		demucsJobs: integer('demucs_jobs'),
		asrCompute: text('asr_compute'),
		handSet: text('hand_set'),
		// The setup's one short name from hello (`cpu-32c`, `cuda-rtx3080+manual`, #5999).
		profile: text('profile'),
		vadThreads: integer('vad_threads'),
		emissionThreads: integer('emission_threads'),
		warmSeparator: integer('warm_separator', { mode: 'boolean' }),
		// whisper's CTranslate2 threads and how many voice segments it decodes at once (#3831, #3899).
		asrThreads: integer('asr_threads'),
		asrBatch: integer('asr_batch'),
		// The engine behind the worker's default ASR, `whisper` or `cohere` (#5700).
		asrEngine: text('asr_engine', { enum: ASR_ENGINES }),
		// Whether the worker's boot warm-up ran, so a slow first job reads as a cold model load (#4351).
		warmup: integer('warmup', { mode: 'boolean' }),
		// Cohere's windows per `generate`, whatever engine the worker defaults to (#4679).
		cohereBatch: integer('cohere_batch')
	},
	(t) => ({
		byMedia: index('job_attempts_media_idx').on(t.mediaId, t.enqueuedAt),
		byProcess: index('job_attempts_processing_idx').on(t.processingId),
		byJob: index('job_attempts_job_idx').on(t.jobId),
		byTypeFinished: index('job_attempts_type_finished_idx').on(t.jobType, t.finishedAt)
	})
);

// A party: it starts at the first turn after 6 hours with none and ends at its last turn. See docs/SERVER.md#your-night.
// D-20 (#5429): the room's next night has its row from its first snapshot on, under the id phones were sent, with
// `ended_at` null until its first turn or End the night, so a restart keeps that id (#4051).
export const nights = sqliteTable(
	'nights',
	{
		id: text('id').primaryKey(),
		roomId: roomRef('room_id').notNull(),
		startedAt: integer('started_at').notNull(),
		endedAt: integer('ended_at'),
		// D-35: the unit the night's cheers are in. Every row the baseline makes is 'people' (D-06).
		cheersUnit: text('cheers_unit', { enum: ['people'] })
			.notNull()
			.default('people'),
		// D-35: the room's name as it was that night, so a renamed or deleted room never rewrites history.
		place: text('place'),
		// D-23 (#2486): when End the night closed it, so a restart still knows the next turn starts a new night.
		closedAt: integer('closed_at'),
		// D-39: who ended it, for a cold /ended's `byMe` and `byFirstName`. On the open night, from End now on, so a
		// restart inside the Undo window still names them (`RoomView.ended.by`).
		endedBySingerId: participantRef('ended_by_singer_id', 'set null'),
		endedByPersonId: personRef('ended_by_person_id'),
		// #5429: the room's night going on is `open`, `ending` inside End the night's 1-minute Undo, then `closed` by the
		// close; a room has one night not closed at most. The columns below are that night's live state, read only
		// while it is open: the room's next night starts with none of it (docs/SERVER.md#party-lifecycle).
		status: text('status', { enum: ['open', 'ending', 'closed'] })
			.notNull()
			.default('closed'),
		// D-13/D-39: when Start the party was pressed; null = not started.
		partyStartedAt: integer('party_started_at'),
		// D-22 night phases: the phase on now, auto (the clock suggests) or manual, Last call, and when it last changed
		// (null = never: the room's created_at). A night starts at warm-up, the prototype's "doors" (DL-BLD-66).
		phase: text('phase', { enum: ['warmup', 'peak', 'late'] })
			.notNull()
			.default('warmup'),
		phaseMode: text('phase_mode', { enum: ['auto', 'manual'] })
			.notNull()
			.default('auto'),
		lastCall: integer('last_call', { mode: 'boolean' }).notNull().default(false),
		phaseSince: integer('phase_since'),
		// A phase picked by hand mid-song, held for the song's end (PhasePending as JSON): a restart keeps it (#5360).
		phaseHeld: text('phase_held'),
		// D-23: when End the night was pressed, while `ending`; the close writes it to `closed_at`.
		endingAt: integer('ending_at'),
		// The end paused the song on stage, so an Undo plays it on, after a restart too (#4085).
		endedPaused: integer('ended_paused', { mode: 'boolean' }).notNull().default(false),
		// D-39 "One more song, then end": the turn the night ends after, who asked and when.
		endAfterTurnId: text('end_after_turn_id'),
		endAfterBySingerId: participantRef('end_after_by_singer_id', 'set null'),
		endAfterAt: integer('end_after_at'),
		// When that turn reached the stage, so a restart still reads it leaving as sung (#2548); null until then.
		endAfterStagedAt: integer('end_after_staged_at')
	},
	// D-35's `nights_place_idx (room_id, ended_at)` is this index already, so it is not made twice (03 D-35).
	(t) => ({
		byRoom: index('nights_room_idx').on(t.roomId, t.endedAt),
		byEnded: index('nights_ended_idx').on(t.endedAt),
		openOne: uniqueIndex('nights_open_idx')
			.on(t.roomId)
			.where(sql`${t.status} != 'closed'`),
		statusKnown: check('nights_status', sql`${t.status} IN ('open', 'ending', 'closed')`),
		endingAt: check('nights_ending_at', sql`(${t.status} = 'ending') = (${t.endingAt} IS NOT NULL)`)
	})
);

// One finished, skipped or failed turn, for that singer's own recap. `cheers` counts people (D-06): the rows of
// `performance_cheers` for it. See docs/SERVER.md#your-night.
export const performances = sqliteTable(
	'performances',
	{
		id: text('id').primaryKey(),
		roomId: roomRef('room_id').notNull(),
		nightId: nightRef('night_id').notNull(),
		singerId: participantRef('singer_id', 'cascade').notNull(),
		// Stamped when the singer is kept, so the person's delete (Delete me) takes it and the 90-day guest sweep skips it.
		personId: personRef('person_id', 'cascade'),
		// No foreign key: a turn keeps the id of a song that left the library, which its recap shows as can't-play.
		mediaId: text('media_id').notNull(),
		entryId: text('entry_id').notNull(),
		startedAt: integer('started_at').notNull(),
		endedAt: integer('ended_at').notNull(),
		end: text('end', { enum: ['finished', 'skipped', 'failed', 'cut'] }).notNull(),
		keyShift: integer('key_shift').notNull().default(0),
		keyChanges: integer('key_changes').notNull().default(0),
		guideLevel: real('guide_level'),
		cheers: integer('cheers').notNull().default(0),
		// A joined duet's partner (D-07), for the recap's best duet (T-12); null for a solo.
		partnerSingerId: participantRef('partner_singer_id', 'set null'),
		partnerPersonId: personRef('partner_person_id')
	},
	(t) => ({
		uniqEntry: uniqueIndex('performances_entry_idx').on(t.entryId),
		bySinger: index('performances_singer_idx').on(t.singerId),
		byPerson: index('performances_person_idx').on(t.personId),
		byNight: index('performances_night_idx').on(t.nightId),
		byEnded: index('performances_ended_idx').on(t.endedAt),
		// D-10's room-loves window, and Surprise's "sung tonight" exclusion.
		byRoomEnded: index('performances_room_ended_idx').on(t.roomId, t.endedAt),
		// D-37's "remembered per song": a person's newest performance of a song.
		bySongPerson: index('performances_song_person_idx').on(t.personId, t.mediaId, t.endedAt)
	})
);

// Who cheered a performance, once each (D-06): the dedupe behind `performances.cheers`, one row per phone and, once
// kept, one per person (#5429). Read by nobody but that count. A performance's delete takes its rows, a cheerer's
// participant's or person's delete theirs (the count stays: a number, no one's data).
export const performanceCheers = sqliteTable(
	'performance_cheers',
	{
		performanceId: text('performance_id')
			.notNull()
			.references(() => performances.id, { onDelete: 'cascade' }),
		singerId: participantRef('singer_id', 'cascade').notNull(),
		personId: personRef('person_id', 'cascade'),
		at: integer('at').notNull()
	},
	(t) => ({
		pk: primaryKey({ columns: [t.performanceId, t.singerId] }),
		onePerPerson: uniqueIndex('performance_cheers_person_idx').on(t.performanceId, t.personId),
		bySinger: index('performance_cheers_singer_idx').on(t.singerId)
	})
);

// "Don't keep my nights": a guest's participant or, once kept, the person (exactly one, #5429). Its own table, so no
// roster projection can carry it. Either's delete takes the row.
export const nightOptOuts = sqliteTable(
	'night_opt_outs',
	{
		singerId: participantRef('singer_id', 'cascade'),
		personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at').notNull()
	},
	(t) => ({
		bySinger: uniqueIndex('night_opt_outs_singer_idx').on(t.singerId),
		byPerson: uniqueIndex('night_opt_outs_person_idx').on(t.personId),
		oneSubject: check('night_opt_outs_one_subject', sql`(${t.singerId} IS NULL) <> (${t.personId} IS NULL)`)
	})
);

// D-35 (#2481): a night whose rows of one owner go when it ends (Delete history, Keep off mid-night), kept here so a
// restart before the night ends still drops them. A row goes UNKEPT_HOLD_MS after its drop was applied.
export const nightDiscards = sqliteTable(
	'night_discards',
	{
		roomId: roomRef('room_id').notNull(),
		nightId: nightRef('night_id').notNull(),
		singerId: participantRef('singer_id', 'cascade').notNull(),
		personId: personRef('person_id', 'cascade'),
		why: text('why', { enum: ['history', 'keep'] }).notNull(),
		sangBefore: integer('sang_before', { mode: 'boolean' }).notNull().default(false),
		settledAt: integer('settled_at')
	},
	(t) => ({ pk: primaryKey({ columns: [t.nightId, t.singerId, t.why] }) })
);

// NEW-05: the key and guide a singer set for a song, which a later add of it takes over their last performance's.
// Owned like a playlist: a guest's participant or, once kept, the person (exactly one); either's delete takes it.
export const songPrefs = sqliteTable(
	'song_prefs',
	{
		singerId: participantRef('singer_id', 'cascade'),
		personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
		// No foreign key: a song that left the library keeps its setting, as a performance keeps its id.
		mediaId: text('media_id').notNull(),
		keyShift: integer('key_shift').notNull().default(0),
		// null = the room's default guide.
		guideLevel: real('guide_level'),
		updatedAt: integer('updated_at').notNull()
	},
	(t) => ({
		bySinger: uniqueIndex('song_prefs_singer_idx').on(t.singerId, t.mediaId),
		byPerson: uniqueIndex('song_prefs_person_idx').on(t.personId, t.mediaId),
		oneOwner: check('song_prefs_one_owner', sql`(${t.singerId} IS NULL) <> (${t.personId} IS NULL)`)
	})
);

// Playlists (03 D-08): a guest's are their participant's for the night; Keep me moves them to the person. Exactly one
// owner (#5429), whose delete takes them. See docs/SERVER.md#playlists.
export const playlists = sqliteTable(
	'playlists',
	{
		id: text('id').primaryKey(),
		singerId: participantRef('singer_id', 'cascade'),
		personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull(),
		/** NEW-07: when a song was last queued from it; null until then. The list's first sort key. */
		lastUsedAt: integer('last_used_at')
	},
	(t) => ({
		bySinger: index('playlists_singer_idx').on(t.singerId),
		byPerson: index('playlists_person_idx').on(t.personId),
		oneOwner: check('playlists_one_owner', sql`(${t.singerId} IS NULL) <> (${t.personId} IS NULL)`)
	})
);

// Keyed on the song's origin, with a title/artist snapshot, so an item outlives a library delete (DL-E-08).
export const playlistItems = sqliteTable(
	'playlist_items',
	{
		id: text('id').primaryKey(),
		// The playlist's delete takes its items, so its owner's (Delete me, the guest prune) does too.
		playlistId: text('playlist_id')
			.notNull()
			.references(() => playlists.id, { onDelete: 'cascade' }),
		mediaRefSource: text('media_ref_source', { enum: ['youtube', 'local', 'spotify'] }).notNull(),
		mediaRef: text('media_ref').notNull(),
		title: text('title').notNull(),
		artist: text('artist'),
		position: integer('position').notNull(),
		addedAt: integer('added_at').notNull()
	},
	(t) => ({
		uniq: uniqueIndex('playlist_items_song_idx').on(t.playlistId, t.mediaRefSource, t.mediaRef)
	})
);

// D-09: crates belong to the box, scoped by room so they outlast a night. `deleted_at` set = deleted: held for the
// 10 s Undo, then swept.
export const crates = sqliteTable(
	'crates',
	{
		id: text('id').primaryKey(),
		roomId: roomRef('room_id').notNull(),
		name: text('name').notNull(),
		phase: text('phase', { enum: ['warmup', 'peak', 'late'] }),
		hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
		position: integer('position').notNull(),
		/** The singer who made it, for `CrateSummary.by`. */
		createdBy: participantRef('created_by', 'set null'),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull(),
		deletedAt: integer('deleted_at')
	},
	(t) => ({ byRoomLive: index('crates_room_live_idx').on(t.roomId, t.deletedAt) })
);

export const crateItems = sqliteTable(
	'crate_items',
	{
		id: text('id').primaryKey(),
		crateId: text('crate_id')
			.notNull()
			.references((): AnySQLiteColumn => crates.id, { onDelete: 'cascade' }),
		mediaId: mediaRef('media_id').notNull(),
		position: integer('position').notNull()
	},
	(t) => ({
		uniq: uniqueIndex('crate_items_song_idx').on(t.crateId, t.mediaId),
		// The same-song move finds a song's crate rows by `media_id` alone (#5423).
		byMedia: index('crate_items_media_idx').on(t.mediaId)
	})
);

// D-36: settled song searches that matched something, for the door's chips (`recent` by person, `tonight` by room).
// `q` is trimmed and lower-cased. Rows older than 7 days go on each write.
export const searchLog = sqliteTable(
	'search_log',
	{
		id: text('id').primaryKey(),
		roomId: roomRef('room_id').notNull(),
		singerId: participantRef('singer_id', 'cascade'),
		personId: personRef('person_id', 'cascade'),
		q: text('q').notNull(),
		at: integer('at').notNull()
	},
	(t) => ({
		byRoomAt: index('search_log_room_at_idx').on(t.roomId, t.at),
		bySingerAt: index('search_log_singer_at_idx').on(t.singerId, t.at),
		// `recent` by person, and merge and Delete me (#5423).
		byPersonAt: index('search_log_person_at_idx').on(t.personId, t.at)
	})
);

// #6103: what one YouTube Music lookup made of an outside list's track, so the same track is never looked up twice in
// 30 days. Encore's own data, not a provider's: `track_key` is a SHA-256 of the track's normalised artist, title and
// length bucket, so no provider's track names are copied to disk.
// A library match is never stored (the library is checked first, every time). See docs/SERVER.md#outside-lists.
export const trackMatches = sqliteTable(
	'track_matches',
	{
		trackKey: text('track_key').primaryKey(),
		state: text('state', { enum: ['matched', 'miss'] }).notNull(),
		// Set with `matched`: the origin a song is made from, as `media.source` / `media.source_ref`.
		source: text('source', { enum: ['youtube'] }),
		sourceRef: text('source_ref'),
		matchedAt: integer('matched_at').notNull()
	},
	(t) => ({
		byMatchedAt: index('track_matches_matched_at_idx').on(t.matchedAt)
	})
);

/** `media.play_count` is the lifetime total and drives LRU retention; this answers WHEN, which a counter cannot and `queue_entries` cannot either, being wiped every flush. Deliberately no `singer_id`. */
export const plays = sqliteTable(
	'plays',
	{
		id: text('id').primaryKey(),
		mediaId: mediaRef('media_id').notNull(),
		// Prevents double-counting when a process completion re-emits now-playing for a song on screen.
		entryId: text('entry_id').notNull(),
		at: integer('at').notNull()
	},
	(t) => ({
		byAt: index('plays_at_idx').on(t.at),
		byMedia: index('plays_media_idx').on(t.mediaId, t.at),
		// One play per queue entry, enforced DURABLY: the in-memory dedup is not trusted alone.
		uniqEntry: uniqueIndex('plays_entry_idx').on(t.entryId)
	})
);

// A guest's "this song's lyrics are wrong" (D-29). Admin reads and closes them; fixing lyrics stays admin-only.
export const lyricsReports = sqliteTable(
	'lyrics_reports',
	{
		id: text('id').primaryKey(),
		mediaId: mediaRef('media_id').notNull(),
		// NULL once the guest who sent it is pruned: the report stays the admin's to read, naming nobody.
		bySingerId: participantRef('by_singer_id', 'set null'),
		// The kept person, so one person's open report holds across their nights; NULL for a guest. Delete me takes it.
		byPersonId: personRef('by_person_id', 'cascade'),
		kind: text('kind', { enum: ['timing', 'words', 'wrong-song', 'other'] }).notNull(),
		// The lyric line on screen when the guest reported (#3632); NULL when they reported from outside the song.
		line: text('line'),
		note: text('note'),
		createdAt: integer('created_at').notNull(),
		closedAt: integer('closed_at'),
		closedBy: text('closed_by'),
		closedReason: text('closed_reason', { enum: ['fixed', 'not-a-problem'] })
	},
	(t) => ({
		byCreated: index('lyrics_reports_created_idx').on(t.createdAt),
		byMedia: index('lyrics_reports_media_idx').on(t.mediaId),
		// One OPEN report per singer per song, held by the DB too; the kept-person check is the repository's.
		openPerSinger: uniqueIndex('lyrics_reports_open_idx')
			.on(t.mediaId, t.bySingerId)
			.where(sql`${t.closedAt} IS NULL`)
	})
);
