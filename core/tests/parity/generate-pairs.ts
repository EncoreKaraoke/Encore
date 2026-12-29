// Writes tests/parity/pairs.ts from the design repo's handoff (QA-01): 01 §2's route tables for the app side,
// each screen spec's §2 "Prototype reference" for the prototype side. Run from core/:
//   bun tests/parity/generate-pairs.ts <path to an EncoreUI-Assets checkout>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BEHAVIOUR_ONLY_PROTOS, type Pair, type Surface } from './harness';
import { STATES } from '../../src/lib/server/dev/fixture-registry';
import { isAdminState } from '../../src/lib/admin/fixtures';

const SURFACES: Surface[] = ['client', 'admin', 'tv'];
const VIEWPORTS: Record<Surface, Pair['viewports']> = {
	// 1024 on every PR: the side panel's first width (WIDE.md), for every client screen, not only the room's (#4361).
	client: ['p390', 'p320', 't768', 'w1024', 'w1280'],
	// 00-shell: a tablet in portrait gets the phone shell, 1024 the laptop shell's narrowest pane.
	admin: ['w1280', 'p390', 't768', 'w1024'],
	tv: ['tv1080']
};
/** ENC-WIDE-007…012: a client screen whose wide layout is checked runs at every width C1 names, 1024 and 1440 too. */
const WIDE_CHECKED = /^(C-01|G-0[1-4]|S-0[1-69]|S-1[01])$/;
/** A step the harness takes itself: S-01's "+ Phone is offline" (or "+ offline", "→ Phone is offline"). */
const OFFLINE_STEP = /(\+|→)\s*(Phone is\s+)?offline\b/i;
/** H-07-AT-04's `H-07/menu`: "⋯ on Jo", Jo's row menu opened on both sides (`menu-jo`). */
const MENU_STEP = /,\s*⋯ on Jo\b/;
/** G-21's "Menu on your first song": "⋯ on Valerie", Mine's first song's menu opened on both sides (`menu-valerie`). */
const MINE_MENU_STEP = /,\s*⋯ on Valerie\b/;
/** G-21's Swap flow, "⋯ → Swap for another song → `#discover`": its ways in start at Mine (`#now/songs`), where the
 *  harness takes ⋯ › Swap on both sides (`swap`); `#discover` alone is G-05's Discover, with no swap plate. */
const SWAP_STEP = /⋯\s*→\s*Swap for another song\b/;
/** G-25's Discover turn-swap plate, "`#upnow/failed` → Pick another song": both sides start on the failed turn at its
 *  moment (the Failed row's own URLs) and tap Pick another song (`pick-another`). The App cell's `state=turn-swap` is
 *  no fixture state: the plate's mode travels in `page.state`. */
const PICK_ANOTHER_STEP = /`#upnow\/failed`\s*→\s*Pick another song\b/;
/** G-28's No invites, "`#invite` after answering": a cold `#invite` seeds an invite, so the harness answers it and
 *  opens the sheet again (`answered`). */
const ANSWERED_STEP = /`#invite`\s+after answering\b/;
/** C-23's Someone else is host: "`?at=duet`, open Room settings › Host", which a cold `#host` can't be (it makes Sam
 *  host); the harness goes to Host controls in-app (`host-row`), the app loads `/room/host`. */
const HOST_ROW_STEP = /^\s*`[^`]+`,\s*open Room settings › Host\b/;
/** G-33's No nights: the prototype deletes the history from its confirm, then opens Your nights; the app's fixture
 *  starts with none (`no-nights`). */
const DELHIST_STEP = /`#confirm\/delhist`\s*→\s*Delete my history\s*→\s*`#nights`/;
const NO_NIGHTS = { ref: { query: '', hash: '#confirm/delhist' }, app: '/you/nights?state=no-nights' };
/** G-13's empty (new list): `#playlist/pl-n1` is only there once G-14 makes it, so the prototype starts on New
 *  playlist at the App cell's moment and creates "Go-tos" (`new-list`); the app's fixture has it (`playlist-empty`). */
const NEW_LIST_STEP = /G-14 Create with "Go-tos"\s*→\s*`#playlist\/pl-n1`/;
const NEW_LIST_REF = { query: '?at=theo', hash: '#newlist' };
/** G-31's has login: `#password` → Save password, at the App cell's moment; the prototype lands on Account (`password`). */
const PASSWORD_STEP = /`#password`\s*→\s*Save password\b/;
const PASSWORD_REF = { query: '?at=theo', hash: '#password' };
/** S-05's drawer-open row, "`?at=theo#now/line`, swipe a row": the harness takes your Valerie out from its ⋯ (Remove from
 *  the line, the swipe's own action) on both sides and holds the Undo toast (`remove-yours`, #4466). */
const REMOVE_ROW_STEP = /`\?at=theo#now\/line`,\s*swipe a row\b/;
const FAILED_TURN = { ref: { query: '?at=theo', hash: '#upnow/failed' }, app: '/turn?at=theo&state=failed' };
const viewportsOf = (surface: Surface, id: string): Pair['viewports'] =>
	surface === 'client' && WIDE_CHECKED.test(id)
		? ['p390', 'p320', 't768', 'w1024', 'w1280', 'w1440']
		: VIEWPORTS[surface];
/** The prototype's `?at=` joins this phone as Sam first (app.js `applyMoment` → `autoJoin`), so a state seen before
 *  you've joined is its hash alone: G-01's empty name is `#join-name` with no moment, whatever §2 adds. */
const BEFORE_JOINING = new Set(['#join-name']);
const MODE: Record<Surface, Pair['mode']> = { client: 'visual', admin: 'visual', tv: 'behaviour' };
/** Client prototype hashes whose app URL is not the route alone: where each renders on the app. The error page has
 *  no route of its own (S-02 §10, S-03 §10): S-02 is a fixture `state` that fails `/`'s load, S-03 any unmatched
 *  path. S-08 names who removed you only through its fixture `state`, on a moment (`at`, Theo's when none); S-07's
 *  night has ended only in its fixture `state` (`/ended` otherwise goes home), at the finale when none. G-28's invite is
 *  Priya's in its fixture `state`, answered at its own URL; with no moment (`#invite` alone) there's none to answer.
 *  C-10's Only you and G-20's Mine are their own states (#2840): the route alone draws the default one. So are C-23's
 *  host view (this phone the host, C-23-AT-04) and its hand-over, G-02's expired code, C-22's Take host? (opened over
 *  /room, C-22-AT-04; Alex the host for `/taken`), G-01's colour view, and G-24's End song confirm over Singing. An
 *  entry here answers where the spec's App cell names a URL plus a step. */
const STATE_ROUTES: Record<
	string,
	{
		path: string;
		state?: string;
		at?: string;
		query?: string;
		needsAt?: true;
		overCell?: true;
		seedOnly?: true;
		/** The screens whose pairs take this entry; the others naming the hash keep theirs. */
		only?: string[];
	}
> = {
	error: { path: '/', state: 'error' },
	// S-04's shelves of tiles: Discover with its lists on the way.
	'discover/loading': { path: '/', state: 'loading' },
	// G-05 §5: Discover with its shelves failed, the page and its other lists loaded.
	'discover/error': { path: '/', state: 'ideas-error' },
	notfound: { path: '/no-such-page' },
	// G-06's "Looking…" is the prototype's first 700 ms; the app holds its online part there (G-06-AT-07).
	'search/abba': { path: '/search', query: 'q=abba', state: 'online-pending' },
	removed: { path: '/removed', state: 'removed', at: 'theo' },
	ended: { path: '/ended', state: 'ended', at: 'finale' },
	'ended/host': { path: '/ended', state: 'ended-by-me', at: 'finale' },
	invite: { path: '/duet/islands', query: 'invite=t-priya', state: 'invite', needsAt: true },
	'people/empty': { path: '/room/people', state: 'people-empty' },
	// party.js seeds G-20's four songs only with no `?at=` (G-05); a named moment shows its own Mine (`seedOnly`).
	'now/songs': { path: '/line', query: 'view=mine', state: 'mine-seed', seedOnly: true },
	host: { path: '/room/host', query: 'host=me' },
	'host/pending': { path: '/room/host', query: 'host=me', state: 'handover-pending' },
	// C-23-AT-04: Hand over host open over the host view on load.
	handto: { path: '/room/host', query: 'host=me', state: 'hand-over' },
	'join-code/expired': { path: '/join', state: 'code-expired' },
	takehost: { path: '/room', state: 'take-host' },
	'takehost/taken': { path: '/room', query: 'host=alex', state: 'take-host' },
	// C-25: Alex the host has invited this phone; the sheet opens over Discover, as the prototype's (#3030).
	becomehost: { path: '/', query: 'host=alex', state: 'become-host' },
	// C-24: Skip's locked sheet over Discover, as the prototype's deep link opens it; quiet, with Alex's phone quiet.
	'locked/skip': { path: '/', state: 'locked-skip' },
	'locked/quiet': { path: '/', state: 'host-quiet' },
	'becomehost/expired': { path: '/', query: 'host=alex', state: 'become-host-expired' },
	'join-colour': { path: '/join/PINE42', state: 'join-colour' },
	// S-11 (01 §7.1): the preview says the room is full.
	'join-full': { path: '/join/PINE42', state: 'join-full', at: 'arrive' },
	// G-01 §5: Finding the party… held, and the preview's `410 room_ended` (its §2 rows' App cells say `phone/`).
	'join-finding': { path: '/join/PINE42', state: 'join-finding', at: 'arrive' },
	'join-ended': { path: '/join/PINE42', state: 'join-ended', at: 'arrive' },
	// G-03: Welcome back needs the preview to know this phone; the App cell names the route alone (`overCell`).
	'join-back': { path: '/join/PINE42', state: 'returning', at: 'arrive', overCell: true },
	// G-04-AT-04: the log-in sheet over Welcome back, as the prototype's `#login` draws it (app.js:1909, #3305).
	login: { path: '/join/PINE42/login', state: 'returning', at: 'arrive', overCell: true, only: ['G-04'] },
	// S-01's You're up is G-24's: Sam's own turn, at theo, where Sam has one (`#upnow` alone is arrive, with none).
	upnow: { path: '/turn', state: 'youre-up', at: 'theo' },
	'confirm/endsong': { path: '/turn', state: 'singing,confirm-endsong', needsAt: true },
	// `#singing` is Sam's own song; at a moment where Sam isn't up (`#singing` alone is arrive), the turn is theo's.
	singing: { path: '/turn', state: 'singing', at: 'theo' },
	// G-23 (#5646): On deck is the drawer's subpage at `/now/deck`, not 01 §2's `/turn`.
	next: { path: '/now/deck', needsAt: true, overCell: true, only: ['G-23'] },
	'next/open': { path: '/now/deck', state: 'deck-open', needsAt: true, overCell: true, only: ['G-23'] },
	// S-06-AT-04: the confirms G-37 opens from You, each its own fixture state over `/you` (01 §7.1). S-06's pairs
	// only: G-37's and G-33's compare the page under them too, which is G-29's to match.
	'confirm/leave': { path: '/you', state: 'confirm-leave', only: ['S-06'] },
	'confirm/delhist': { path: '/you', state: 'confirm-delhist', only: ['S-06'] },
	// S-09-AT-04 and S-10-AT-04: layout states, so any client URL; Discover is the one their ATs name.
	waking: { path: '/', state: 'waking' },
	cantmake: { path: '/', query: 'maker=off', state: 'cantmake' },
	// H-05 and C-24: the Room sheet over the drawer (`/now?room=1`, ColdDrawer), Sam joined at arrive as `#room` has it.
	room: { path: '/now', query: 'room=1', at: 'arrive', state: 'joined' },
	// H-07-AT-04's `H-07/sheet`: a row's deep-link sheet (`/line?row=<turnId>`); `nope` is a row that's gone.
	'hostrow/t2': { path: '/line', query: 'row=t2', at: 'arrive', state: 'joined', seedOnly: true },
	'hostrow/nope': { path: '/line', query: 'row=nope', at: 'arrive', state: 'joined', seedOnly: true },
	// G-14 and G-16 have no URL of their own: their fixture states open them on load, G-14 over Discover as the
	// prototype's cold hash draws it, G-16 over its list (G-13). G-36's door opens over Help, where the app has it.
	newlist: { path: '/', state: 'new-list' },
	'newlist/song:valerie': { path: '/', query: 'song=valerie', state: 'new-list' },
	'newlist/rename:pl-road': { path: '/', query: 'list=pl-road', state: 'new-list' },
	...Object.fromEntries(
		['pl-road', 'pl-shower', 'pl-maybe'].map((id) => [`addall/${id}`, { path: `/playlists/${id}`, state: 'add-all' }])
	),
	admin: { path: '/you/help', state: 'admin-door', only: ['G-36'] },
	// The confirms the prototype opens by hash have no URL (AR-34): each is a fixture state over its page (01 §7.1).
	'confirm/rmguest:priya': { path: '/room/people/priya', state: 'confirm-rmguest' },
	'confirm/delcrate:belters': { path: '/room/crates/belters', state: 'confirm-delcrate' },
	// G-08: the prototype's crate is `#browse/crate-<id>`, the app's `/crates/<id>` (Discover's tiles link there);
	// through `/browse/[shelf]` every G-08 pair was a 404 and skipped.
	...Object.fromEntries(
		['belters', 'duets', 'lastcall'].map((id) => [`browse/crate-${id}`, { path: `/crates/${id}` }])
	),
	'confirm/delpl:pl-maybe': { path: '/playlists/pl-maybe', state: 'confirm-delpl' },
	'confirm/stophost': { path: '/room/host', query: 'host=me', state: 'confirm-stophost' },
	// S-06-AT-04's `S-06/endnight` pairs H-09's confirm too. S-06's rmperson row stays H-07's alone: its bare
	// prototype (no `at`) draws an empty page under the sheet, so it would differ at every size; H-07's Confirm compares it.
	'confirm/rmperson:jo': { path: '/line', query: 'person=jo', state: 'confirm-rmperson', only: ['H-07'] },
	'confirm/endnight': { path: '/room', state: 'confirm-endnight', only: ['H-09', 'S-06'] },
	// A hashless reference is keyed by its query: C-12-AT-06's fixture, and C-23's other host at duet (`host-row`).
	'?state=crates-empty': { path: '/room/crates', state: 'crates-empty', only: ['C-12'] },
	'?at=duet': { path: '/room/host', only: ['C-23'] }
};
const stateRouteOf = (ref: { query: string; hash: string }) => {
	const key = ref.hash.slice(1) || ref.query;
	return Object.hasOwn(STATE_ROUTES, key) ? STATE_ROUTES[key] : undefined;
};

/** S-10-AT-04: the prototype's Dev panel switches a spec's Prototype row names, which the harness flips itself. */
const DEV_STEPS: [RegExp, NonNullable<Pair['step']>][] = [
	[/Dev › Song maker is off\b/, 'makeoff'],
	[/Dev › Phone is offline\b/, 'offline'],
	[/Dev › I'm the host\b/, 'hostme']
];
/** C-01-AT-04: the screens whose §2 rows "`ref` + Dev › …" pair with that Dev switch as their step. shortcut: C-01
 *  only; the other screens' Dev rows (~20) come with their own parity issues. */
const DEV_ROW_SCREENS = new Set(['C-01']);
const DEV_ROW = /\s*\+\s*Dev › [^|`]*$/;
/** H-04 §2's Lock everything and Split grid rows say `maker=off` in the App cell only; the Prototype cell needs the same
 *  Dev switch, or the prototype shows every check ready beside the app's one to fix. Split grid is then Song maker
 *  off's pair (the same refs and step), which runs at w1280 too. */
const MAKER_APP_SCREENS = new Set(['H-04']);
const MAKER_OFF = /[?&]maker=off\b/;

/** TV prototype states the app reaches with a fixture override, not a `state` (#2840): what the screen is (D-47
 *  `role`), its sync chip (`drift`, as T-14.spec drives it), a shut-out (`screen`). T-16 is the lobby (it never
 *  covers a song playing), whose page the harness then takes offline as T-16.spec does (#2914). */
const TV_STATE_QUERY: Record<string, string> = {
	'T-13': 'role=board',
	'T-14': 'role=words',
	'T-14/drift': 'role=words&drift=600',
	'T-15/removed': 'screen=removed',
	'T-15/toomany': 'screen=too-many',
	'T-16': 'state=T-02',
	'T-16/now': 'state=T-02'
};

/** The phone prototype with no `?at=` is `arrive` with Sam joined (#2839), so a phone pair naming no moment loads that
 *  night (`?at=arrive&state=joined`), except the screens seen with no room: joining, the error page and not found.
 *  `?at=arrive` is that night too: the prototype joins Sam on any screen but the join ones (app.js `autoJoin`). */
const NO_NIGHT = /^\/(join\b|no-such-page$)/;
const AT_ARRIVE = /[?&]at=arrive(&|$)/;
function onTheNight(url: string | null): string | null {
	if (!url) return url;
	const u = new URL(url, 'http://x');
	const states = u.searchParams.get('state')?.split(',') ?? [];
	const at = u.searchParams.get('at');
	if ((at && at !== 'arrive') || states.includes('joined')) return url;
	if (NO_NIGHT.test(u.pathname) || states.includes('error')) return url;
	const rest = [...u.searchParams]
		.filter(([k]) => k !== 'state' && k !== 'at')
		.map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
	return `${u.pathname}?${['at=arrive', ...rest, `state=${['joined', ...states].join(',')}`].join('&')}`;
}

/** Client prototype references whose moment the app reaches only with fixture states. At `doors` app.js joins Sam
 *  (`applyMoment` → `autoJoin`) into a room it keeps started, and `#now/line` adds Sam's four songs when Sam has none
 *  (app.js `go`), so G-20 Empty's line is Valerie alone; Discover and Now at `doors` are Sam's too (G-18's and H-05's
 *  empty room, the bar saying "Nobody's singing"). At `duet` Kai's song fails only once the duet ends (party.js
 *  `failures`, `after: 'song'`), so the phone's line has no "Picking another song" row yet. With no `?at=`, the same
 *  four songs go in on `arrive` (C-24's line: Valerie after Priya + Mina, Mine (4)). */
const MOMENT_STATES: Record<string, string> = {
	'#now/line': 'mine-seed',
	'?at=doors#now/line': 'joined,mine-seed',
	'?at=doors#discover': 'joined',
	'?at=doors#now/now': 'joined',
	'?at=duet#now/line': 'before-fail'
};
function withStates(url: string | null, extra: string): string | null {
	if (!url) return url;
	const u = new URL(url, 'http://x');
	const states = [...(u.searchParams.get('state')?.split(',') ?? []), ...extra.split(',')];
	u.searchParams.delete('state');
	const rest = [...u.searchParams].map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
	return `${u.pathname}?${[...rest, `state=${states.join(',')}`].join('&')}`;
}
const momentStates = (surface: string, ref: string, url: string | null): string | null =>
	surface === 'client' && Object.hasOwn(MOMENT_STATES, ref) ? withStates(url, MOMENT_STATES[ref]!) : url;

/** The admin prototype with no `?at=` is `theo` (admin-data.js), so a worker, account, metrics or library pair naming
 *  no moment or state loads that box; without it the app's page reads the live core, which has no fixture workers (its
 *  status strip, Now banner and dock then say no worker is connected).
 *  shortcut: the workers, account, metrics and library routes only (A-08, A-10, A-11, A-12, A-18, A-23, A-24); widen
 *  when another admin screen's pairs read the box. */
function onTheBox(url: string | null): string | null {
	if (!url || !/^\/admin\/(workers\/|accounts\/|metrics([/?#]|$)|library([/?#]|$))/.test(url)) return url;
	const u = new URL(url, 'http://x');
	// A `state` already loads the fixture box (channel.ts).
	return u.searchParams.has('at') || u.searchParams.has('state')
		? url
		: `${u.pathname}?${['at=theo', u.search.slice(1)].filter(Boolean).join('&')}${u.hash}`;
}

/** A prototype reference: optional `index.html`, then a query and/or a hash; nothing elided (`…`). */
const PROTO_RE = /^(?:index\.html)?(\?[\w=&%.,-]*)?(#[\w/.:=%-]*)?$/;
/** A row or clause that needs a Dev panel step or a gesture to reach its state isn't a loadable pair; nor one that walks
 *  there from one reference to the next (G-24's After-song is `#singing` → `#confirm/endsong` → End my song, none of
 *  them it), or one that closes what the reference opens (S-01's `#now/line` → close). A `→` to a result
 *  (`#person/nobody` → S-03) still pairs. S-05's other toasts need a gesture or a Dev action; tests/component/s05.spec.ts
 *  checks them. */
const NEEDS_STEPS =
	/Dev ›|\+\s*Dev action\b|`\s*→\s*`|→\s*close\b|\bthen\b|\btap\b|\bswipe\b|\bframe\b|\bdrag\b|\bhover\b/i;
/** Nor is one clause of a row that only gets there after an edit (G-20's Empty at `?at=late`, whose line is full until
 *  every song goes; G-21's Out of the line, after Leave the line on `#next`; H-10's no crates, after deleting every
 *  crate; G-30's name taken, typed and saved;
 *  #2840); the row's other clauses still pair. */
const CLAUSE_STEPS = /\bafter (removing|leave|deleting)\b|\btype\s+[`"][^`"]+[`"]|\btyped and saved\b/i;

const ticks = (s: string) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
const plain = (s: string) =>
	s
		.replace(/`[^`]*`/g, '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/[*_]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
const cells = (row: string) =>
	row
		.replace(/^\||\|$/g, '')
		.split('|')
		.map((c) => c.trim());
const section = (md: string, heading: RegExp) => {
	const lines = md.split('\n');
	const start = lines.findIndex((l) => heading.test(l));
	if (start < 0) return [];
	const end = lines.findIndex((l, i) => i > start && /^#{2,3} /.test(l) && !heading.test(l));
	return lines.slice(start + 1, end < 0 ? undefined : end);
};

function protoRefs(token: string): { query: string; hash: string } | null {
	const m = PROTO_RE.exec(token.replace(/^prototypes\/app\/(client|admin|tv)\//, ''));
	// A param named without a value (`?at=`) or a placeholder (`#hash`) is prose about the syntax, not a route.
	if (!m || (!m[1] && !m[2]) || m[1] === '?' || /=(&|$)/.test(m[1] ?? '') || /^#(hash)?$/.test(m[2] ?? '#x'))
		return null;
	return { query: m[1] ?? '', hash: m[2] ?? '' };
}

/** 01 §2.1 / §2.2: prototype hash (or bare query) → app URL template, and screen ID → its prototype routes. */
function routeMap(arch: string): { map: Map<string, string>; byScreen: Map<string, string[]> } {
	const map = new Map<string, string>();
	const byScreen = new Map<string, string[]>();
	for (const heading of [/^### 2\.1 /, /^### 2\.2 /]) {
		const rows = section(arch, heading).filter((l) => l.startsWith('|'));
		const header = cells(rows[0] ?? '');
		const protoCol = header.findIndex((h) => /Prototype/i.test(h));
		for (const row of rows.slice(2)) {
			const c = cells(row);
			if (protoCol < 0) continue;
			const tokens = ticks(c[protoCol] ?? '').filter((t) => protoRefs(t));
			for (const id of (c[1] ?? '').match(/\b[A-Z]-\d{2}\b/g) ?? [])
				byScreen.set(id, [...(byScreen.get(id) ?? []), ...tokens]);
			const url = ticks(c[0] ?? '').find((t) => t.startsWith('/'));
			if (!url) continue;
			for (const t of tokens) {
				const p = protoRefs(t)!;
				map.set(p.hash || p.query, url.split(/[\s?]/)[0]);
			}
		}
	}
	return { map, byScreen };
}

/** Params the prototype hash never carries, from the fixture room (01 §7; tests/fixtures/party, every moment). */
const FIXTURE_PARAMS: Record<string, string> = { code: 'PINE42' };
/** The prototype's "me" is this phone; the fixture room's own singer for it is Sam (`sam`). */
const ME = 'sam';

/** Fills `[param]` segments from the hash's later segments, then the fixture room; null when neither has one. */
function fill(template: string, rest: string[]): string | null {
	const params = (template.match(/\[[^\]]+\]/g) ?? []).map((p) => p.slice(1, -1));
	const values = params.map((p, i) => (p === 'personId' && rest[i] === 'me' ? ME : (rest[i] ?? FIXTURE_PARAMS[p])));
	if (values.some((v) => v === undefined)) return null;
	let i = 0;
	return template.replace(/\[[^\]]+\]/g, () => encodeURIComponent(values[i++]));
}

function appUrl(
	surface: Surface,
	ref: { query: string; hash: string },
	routes: Map<string, string>,
	screen?: string
): string | null {
	// The app's fixture params (01 §7): only `at` and `phase` mean the same on both sides; TV states go in `state`.
	const q = new URLSearchParams(ref.query.slice(1));
	const keep: string[] = [];
	for (const k of ['at', 'phase']) if (q.has(k)) keep.push(`${k}=${encodeURIComponent(q.get(k)!)}`);
	// The admin prototype's `?dev=` states are the app's `?state=` ones (A-06 §2's App column, #2840).
	const dev = q.get('dev');
	if (surface === 'admin' && dev && isAdminState(dev)) keep.push(`state=${dev}`);
	const hash = ref.hash.slice(1);
	// 01 §2.2: A-10 is the `?test` sheet on A-08's route, which the same row maps `#test/<id>` to.
	if (surface === 'admin' && hash.split('/')[0] === 'test') keep.push('test');
	if (surface === 'tv') {
		if (Object.hasOwn(TV_STATE_QUERY, hash)) keep.push(TV_STATE_QUERY[hash]!);
		else if (hash) keep.push(`state=${hash}`);
		return '/tv' + (keep.length ? '?' + keep.join('&') : '');
	}
	const [head, ...rest] = hash.split('/');
	const entry = stateRouteOf(ref);
	const stateRoute = entry?.only && !entry.only.includes(screen ?? '') ? undefined : entry;
	if (stateRoute?.needsAt && !q.has('at')) return null;
	if (stateRoute) {
		const at = stateRoute.at && !q.has('at') ? [`at=${stateRoute.at}`] : [];
		const s = [
			...at,
			...keep,
			...(stateRoute.query ? [stateRoute.query] : []),
			...(stateRoute.state && !(stateRoute.seedOnly && q.has('at')) ? [`state=${stateRoute.state}`] : [])
		];
		return stateRoute.path + (s.length ? '?' + s.join('&') : '');
	}
	let path: string | null = null;
	const exact = routes.get(ref.hash || ref.query);
	if (exact && !exact.includes('[')) path = exact;
	else
		for (const [key, template] of routes) {
			if (key.slice(1).split('/')[0] !== head || !head) continue;
			path = fill(template, rest);
			if (path) break;
		}
	if (!path) return null;
	// G-06: `#search/<words>` is Search with those words typed (`?q=`).
	if (head === 'search' && rest[0]) keep.push(`q=${encodeURIComponent(rest[0])}`);
	return path + (keep.length ? '?' + keep.join('&') : '');
}

interface Spec {
	id: string;
	surface: Surface;
	md: string;
}

function specs(root: string): Spec[] {
	return SURFACES.flatMap((surface) => {
		const dir = join(root, 'implementation', 'screens', surface);
		return readdirSync(dir)
			.filter((f) => /^[A-Z]-\d{2}-.*\.md$/.test(f))
			.sort()
			.map((f) => ({ id: f.slice(0, 4), surface, md: readFileSync(join(dir, f), 'utf8') }));
	});
}

/** A §2 table's App cell (#2840): its URLs, each a path or a query on the screen's own route, in the order the row's
 *  prototype references go (G-24's Singing: `?at=theo` · `?at=finale` on both sides); `null` when it names no URL (a
 *  Playwright step, a timing); `undefined` when the table has no App column. */
function appCell(cell: string | undefined): string[] | null | undefined {
	if (cell === undefined) return undefined;
	// A URL plus a step (`… + End song`, `+ type + Save`) isn't the state's URL on its own.
	if (/`\s*\+|\+\s*[A-Za-z]/.test(cell)) return null;
	const urls = ticks(cell).filter((t) => /^[/?]/.test(t) && !/\s/.test(t));
	return urls.length ? urls : null;
}

/** G-26's App cells are Singing's URL `+ click` (Key and guide), the sheet `#sound/turn` opens on load: the URL, and
 *  the `key-guide` step on the app's side. */
const KEY_GUIDE_SCREENS = new Set(['G-26']);
const CLICK_APP = /`\s*\+\s*click\b/;

/** A §2 table row's label, state cell and App URLs. */
function tableUnit(c: string[], appCol: number, id: string) {
	const cell = appCol < 0 ? undefined : c[appCol];
	const keyGuide = KEY_GUIDE_SCREENS.has(id) && !!cell && CLICK_APP.test(cell);
	const app = keyGuide ? ticks(cell!).filter((t) => /^[/?]/.test(t) && !/\s/.test(t)) : appCell(cell);
	return { label: plain(c[0]), text: c[1] ?? '', app, ...(keyGuide && { keyGuide }) };
}

/** The app URL for a row's k-th prototype reference: its own when the cell gives one per reference, else the first. */
const appFor = (apps: string[] | null | undefined, k: number) =>
	apps === undefined ? undefined : apps === null ? null : (apps[k] ?? apps[0]!);

/** Every loadable prototype reference in a spec's §2, with the state it names and, when the table gives one, the
 *  app URL that state has. */
interface Reference {
	name: string;
	ref: { query: string; hash: string };
	app?: string | null;
	step?: Pair['step'];
}

function references(md: string, id = ''): Reference[] {
	const out: Reference[] = [];
	let appCol = -1;
	// A-26's "**No parity pair.**" names a design mock's queries (`?empty=1`), not prototype states.
	if (section(md, /^## 2\b/).some((l) => /^\*\*No parity pair\.\*\*/.test(l))) return out;
	for (const line of section(md, /^## 2\b/)) {
		if (/^\| *State *\|/i.test(line)) appCol = cells(line).findIndex((h) => /^App\b/i.test(h));
		const units: { label: string; text: string; app: string[] | null | undefined; keyGuide?: boolean }[] =
			line.startsWith('|')
				? /^\|[\s|:-]+\|?$/.test(line) || /^\| *State *\|/i.test(line)
					? []
					: [tableUnit(cells(line), appCol, id)]
				: line.split(/;\s+|\.\s+/).map((text) => ({ label: plain(text.split('`')[0]), text, app: undefined }));
		for (const u of units) {
			// One trailing Dev switch the harness flips (DEV_STEPS), on a screen that pairs them: the rest is the row.
			// An H-04 row whose App cell alone says `maker=off` takes Song maker is off as its step (MAKER_APP_SCREENS).
			const makerOnly = MAKER_APP_SCREENS.has(id) && !!u.app?.some((a) => MAKER_OFF.test(a));
			const dev =
				DEV_ROW_SCREENS.has(id) && DEV_ROW.test(u.text)
					? DEV_STEPS.find(([re]) => re.test(u.text))
					: makerOnly
						? DEV_STEPS[0]
						: undefined;
			if (dev) u.text = u.text.replace(DEV_ROW, '');
			const removeRow = REMOVE_ROW_STEP.test(u.text);
			if (NEEDS_STEPS.test(u.text) && !removeRow) continue;
			// `; ` and `, or ` part a row's ways in (G-02's expired code: a URL, or typing an old code).
			const clauses = u.text.split(/;\s+|,\s+or\s+/).filter((c) => !CLAUSE_STEPS.test(c));
			const swap = SWAP_STEP.test(u.text);
			const pick = PICK_ANOTHER_STEP.test(u.text);
			const delhist = DELHIST_STEP.test(u.text);
			const newList = NEW_LIST_STEP.test(u.text);
			const password = PASSWORD_STEP.test(u.text);
			const refs = newList
				? [NEW_LIST_REF]
				: password
					? [PASSWORD_REF]
					: swap
						? [{ query: '', hash: '#now/songs' }]
						: pick
							? [FAILED_TURN.ref]
							: delhist
								? [NO_NIGHTS.ref]
								: clauses
										.flatMap(ticks)
										.flatMap((t) => protoRefs(t) ?? [])
										// Prose's bare query names an override (C-01's "the `?host=me` … overrides"), not a state to draw.
										.filter((ref) => line.startsWith('|') || ref.hash);
			if (pick) u.app = [FAILED_TURN.app];
			if (delhist) u.app = [NO_NIGHTS.app];
			const step = dev
				? dev[1]
				: pick
					? ('pick-another' as const)
					: OFFLINE_STEP.test(u.text)
						? ('offline' as const)
						: MENU_STEP.test(u.text)
							? ('menu-jo' as const)
							: MINE_MENU_STEP.test(u.text)
								? ('menu-valerie' as const)
								: swap
									? ('swap' as const)
									: ANSWERED_STEP.test(u.text)
										? ('answered' as const)
										: HOST_ROW_STEP.test(u.text)
											? ('host-row' as const)
											: u.keyGuide
												? ('key-guide' as const)
												: delhist
													? ('delhist' as const)
													: newList
														? ('new-list' as const)
														: password
															? ('password' as const)
															: removeRow
																? ('remove-yours' as const)
																: undefined;
			refs.forEach((ref, k) => {
				const app = appFor(u.app, k);
				out.push({ name: u.label || 'default', ref, ...(app !== undefined && { app }), ...(step && { step }) });
			});
		}
		if (!line.startsWith('|')) appCol = -1;
	}
	return out;
}

/** The App cell's URL: a bare query (`?state=first`) is on the route 01 §2 gives the state. A `state` the fixture
 *  loader doesn't have yet is no URL (the pair skips, rather than fail on the loader's 400). */
function ownApp(surface: Surface, app: string, routed: string | null): string | null {
	const base = routed?.split('?')[0];
	const url = app.startsWith('/') ? app : base ? base + app : null;
	if (!url) return null;
	const known = (n: string) => (surface === 'admin' ? isAdminState(n) : Object.hasOwn(STATES, n) || isAdminState(n));
	const states = new URL(url, 'http://x').searchParams.getAll('state').flatMap((s) => s.split(','));
	return states.every(known) ? url : null;
}

/** 01 §2's references for a screen, as base-route pairs. Where the spec's own header has a Prototype row, only the
 *  hashes it names (01 §2.1's layout-state row lists S-09's `#waking` beside S-10's `#cantmake`), at its moment
 *  (`?at=theo`) and with its Dev switch as the pair's step. */
function baseRoutes(md: string, tokens: string[]): Reference[] {
	const row = md.split('\n').find((l) => /^\| *Prototype *\|/.test(l));
	const named = row ? ticks(row).flatMap((t) => protoRefs(t) ?? []) : [];
	const hashes = new Set(named.map((r) => r.hash).filter(Boolean));
	const query = named.find((r) => !r.hash)?.query ?? '';
	const step = row ? DEV_STEPS.find(([re]) => re.test(row))?.[1] : undefined;
	return tokens
		.map((t) => protoRefs(t)!)
		.filter((ref) => !hashes.size || hashes.has(ref.hash))
		.map((ref) => ({
			name: 'base route',
			ref: hashes.size && !ref.query ? { ...ref, query } : ref,
			...(step && { step })
		}));
}

/** H-07-AT-04's `H-07/sheet` names Jo's row as `t2`, an id neither side gives it (#4819): the prototype numbers rows
 *  across every moment it builds (data.js `seq`), so at `?at=theo` Jo's is `t5`, and the app's rows are turn ids. */
const ROW_IDS: Record<string, { proto: string; app: string }> = {
	'hostrow/t2': { proto: 'hostrow/t5', app: 'turn-jo-dancing-queen' }
};

export function generate(root: string): { ids: string[]; pairs: Pair[] } {
	const { map: routes, byScreen } = routeMap(readFileSync(join(root, 'implementation', '01-architecture.md'), 'utf8'));
	const all = specs(root);
	const pairs: Pair[] = [];
	for (const { id, surface, md } of all) {
		const seen = new Set<string>();
		const names = new Map<string, number>();
		const own = references(md, id);
		// A spec whose §2 states all need Dev steps (S-10) still pairs its base route from 01 §2.
		const refs: Reference[] = own.length ? own : baseRoutes(md, byScreen.get(id) ?? []);
		for (const { name, ref, app, step } of refs) {
			const protoQuery = surface === 'client' && BEFORE_JOINING.has(ref.hash) ? '' : ref.query;
			const rows = ROW_IDS[ref.hash.slice(1)];
			const proto = `prototypes/app/${surface}/index.html${protoQuery}${rows ? `#${rows.proto}` : ref.hash}`;
			// A step makes its own pair of a page another row compares as it loads (G-25's failed turn, then the plate).
			const key = step ? `${proto} ${step}` : proto;
			// G-26's Wide row is its Open over Singing at 1280 again, the sheet the `key-guide` step opens.
			if (seen.has(key) || (!step && app === null && seen.has(`${proto} key-guide`))) continue;
			seen.add(key);
			const n = (names.get(name) ?? 0) + 1;
			names.set(name, n);
			// The spec's own App column wins where it names one (#2840); 01 §2's route for the hash otherwise.
			// TV specs' App column describes behaviour, not a URL, so the TV keeps its `state` mapping. Where the App
			// cell gives no URL of its own (a step), a STATE_ROUTES entry for the hash is this file's answer.
			// An entry marked `overCell` wins over the App cell too: the cell names the route, the entry its state.
			const entry = stateRouteOf(ref);
			const routed = () => appUrl(surface, ref, routes, id);
			const cell =
				app === undefined || surface === 'tv' || entry?.overCell
					? routed()
					: ((app && ownApp(surface, app, routed())) ?? (entry && (entry.only ?? [id]).includes(id) ? routed() : null));
			const url = rows && cell ? cell.replace(/\brow=[^&]*/, `row=${rows.app}`) : cell;
			pairs.push({
				screen: id,
				name: n > 1 ? `${name} ${n}` : name,
				proto,
				app: momentStates(
					surface,
					ref.query + ref.hash,
					surface === 'client' && (!ref.query.includes('at=') || AT_ARRIVE.test(ref.query))
						? onTheNight(url)
						: surface === 'admin'
							? onTheBox(url)
							: url
				),
				viewports: viewportsOf(surface, id),
				mode: BEHAVIOUR_ONLY_PROTOS.has(proto) ? 'behaviour' : MODE[surface],
				...(step && { step })
			});
		}
		// A screen with no prototype (A-25) is behaviour-only on the app side (05 §4.6).
		if (!seen.size) {
			const route = /Route `(\/[^`\s?]*)/.exec(md)?.[1];
			pairs.push({
				screen: id,
				name: 'no prototype',
				proto: null,
				app: route ?? null,
				viewports: viewportsOf(surface, id),
				mode: 'behaviour'
			});
		}
	}
	return { ids: all.map((s) => s.id), pairs };
}

if (import.meta.main) {
	const root = resolve(process.argv[2] ?? '');
	const commit = spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
	if (!commit) throw new Error('usage: bun tests/parity/generate-pairs.ts <EncoreUI-Assets checkout>');
	const { ids, pairs } = generate(root);
	const out = `// GENERATED by tests/parity/generate-pairs.ts from EncoreUI-Assets ${commit}. Do not edit; re-run it.
import type { Pair } from './harness';

export const HANDOFF_COMMIT = '${commit}';

/** Every screen with a spec in implementation/screens/{client,admin,tv}. */
export const SCREEN_IDS: string[] = ${JSON.stringify(ids)};

export const PAIRS: Pair[] = [
${pairs.map((p) => '\t' + JSON.stringify(p)).join(',\n')}
];
`;
	writeFileSync(new URL('./pairs.ts', import.meta.url), out);
	console.log(`pairs.ts: ${pairs.length} pairs over ${ids.length} screens`);
}
