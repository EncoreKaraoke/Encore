// #6057: every notice still shows on every screen that carries one, now that the screens with a header say it there.
// Each band kind (T-06's paused, couldn't play, skipped, back online) on each screen, the way TvApp places it: the
// header's left slot on Singing and Between (`liveStates` then `stateOf`), T-06's band everywhere else (`bandShown`),
// so a headerless screen (T-01, T-03, T-05, T-12) never loses one. The screens with no band at all keep none by their
// own specs (`NO_BAND`).
import { expect, test } from 'bun:test';
import { bandAt, bandShown, holdFailed, HEADER_SCREENS, type Band } from '$lib/tv/notices/queue';
import { liveStates } from '$lib/tv/header/live';
import { stateOf, type HeaderState } from '$lib/tv/header/header';
import type { PersonView, TvNoticeView } from '$lib/party/types';
import type { TvScreenId } from '$lib/tv/screen-of';

const T0 = Date.parse('2026-12-05T22:41:00Z');
const sam = { id: 'p-sam', firstName: 'Sam' } as PersonView;
const notice = (key: string): TvNoticeView => ({
	id: `n-${key}`,
	key,
	by: sam,
	at: new Date(T0 - 1_000).toISOString(),
	expiresAt: new Date(T0 + 4_000).toISOString()
});

/** Every screen `screenOf` gives (`TvScreenId`). */
const SCREENS = '01 02 03 04 05 07 08 12 13 14 15 16'.split(' ').map((n) => `T-${n}` as TvScreenId);
/** No band by their own specs: tap for sound and the test tone take the room's attention, a board or words copy
 *  shows "no notice, band or host chip" (TVS-17), shut out and offline are themselves what the room needs to know. */
const NONE = new Set<TvScreenId>(['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16']);

/** Back online's 2 s, from the socket's return. */
const BACK = { at: T0, until: T0 + 2_000 };
/** Each band kind, as the room makes it. */
const KINDS: { kind: Band['kind']; header: HeaderState['kind'] | null; on: (s: TvScreenId) => Band | null }[] = [
	{ kind: 'paused', header: 'paused', on: (screen) => bandAt({ screen, now: T0, notices: [], pausedBy: sam }) },
	{ kind: 'failed', header: 'couldnt-play', on: (screen) => bandAt({ screen, now: T0, notices: [notice('fail.tv')] }) },
	{ kind: 'skipped', header: 'skipped', on: (screen) => bandAt({ screen, now: T0, notices: [notice('notice.skip')] }) },
	// The header has no word for Back online: it stays T-06's band there too.
	{ kind: 'back', header: null, on: (screen) => bandAt({ screen, now: T0, notices: [], back: BACK }) }
];

type Placed = { header: HeaderState['kind'] | null; band: Band['kind'] | null };
/** Where TvApp shows a band on `screen`: the header's state, T-06's band, or nowhere. */
function placed(band: Band | null, screen: TvScreenId): Placed {
	const states = liveStates({ band, offline: false, retryAt: null, now: T0, lastCall: false, left: 0 });
	const header = HEADER_SCREENS.has(screen) ? stateOf(states, screen === 'T-04' ? 'singing' : 'between') : null;
	return { header: header?.kind ?? null, band: bandShown(band, screen)?.kind ?? null };
}

for (const k of KINDS)
	test(`${k.kind}: shown once on every screen that carries a notice, in the header where there is one`, () => {
		for (const screen of SCREENS) {
			const band = k.on(screen);
			const at = placed(band, screen);
			if (NONE.has(screen)) {
				expect({ screen, at }).toEqual({ screen, at: { header: null, band: null } });
				continue;
			}
			// #2795: a couldn't-play that lands while T-05 is up waits for it to go, then shows whole (below).
			if (k.kind === 'failed' && screen === 'T-05') {
				expect(band).toBeNull();
				continue;
			}
			const want =
				HEADER_SCREENS.has(screen) && k.header ? { header: k.header, band: null } : { header: null, band: k.kind };
			expect({ screen, at }).toEqual({ screen, at: want });
		}
	});

test("a couldn't play held through T-05 shows on the screen after it, whichever that is", () => {
	const fail = notice('fail.tv');
	const held = holdFailed({ done: [] }, 'T-05', [fail], T0, 5_000);
	expect(held.pending?.id).toBe(fail.id);
	for (const screen of SCREENS.filter((s) => !NONE.has(s) && s !== 'T-05')) {
		const after = holdFailed(held, screen, [fail], T0 + 500, 5_000);
		const band = bandAt({ screen, now: T0 + 500, notices: [], failed: after.window });
		const want = HEADER_SCREENS.has(screen)
			? { header: 'couldnt-play' as const, band: null }
			: { header: null, band: 'failed' as const };
		expect({ screen, at: placed(band, screen) }).toEqual({ screen, at: want });
	}
});

test('the header-only states: Reconnecting on both header screens, Last call on Between', () => {
	const states = liveStates({ band: null, offline: true, retryAt: T0 + 3_000, now: T0, lastCall: true, left: 3 });
	expect(stateOf(states, 'between')?.kind).toBe('offline');
	expect(stateOf(states, 'singing')?.kind).toBe('offline');
	const online = liveStates({ band: null, offline: false, retryAt: null, now: T0, lastCall: true, left: 3 });
	expect(stateOf(online, 'between')?.kind).toBe('last-call');
	// Singing says last call in its own bottom band (BottomBand's `lastCall`), not the header.
	expect(stateOf(online, 'singing')).toBeNull();
});
