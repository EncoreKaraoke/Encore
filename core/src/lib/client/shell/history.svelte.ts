// The phone's history rules (01 §6): a finished moment replaces its entry (AR-30); a sheet and the drawer are shallow
// entries that Back closes (AR-32, AR-33); a confirm or event sheet is no entry at all, and Back closes it in place
// (AR-34). Screens call these and never `pushState` or `goto` for an overlay themselves. See
// docs/FRONTEND.md#route-groups.
import { afterNavigate, beforeNavigate, goto, pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';
import { closeNewest, closeOnShallowPop } from '$lib/components/enc/sheet/back-hold';
import { resolve } from '$app/paths';
import { layout } from '$lib/client/layout.svelte';
import { pushTo } from '$lib/client/shell/push/push';
import { focusPageHeading } from '$lib/components/enc/page-heading';
import { markSheetMove } from '$lib/client/shell/sheet-move';
import type { DrawerPart } from '$lib/client/drawer/snaps';

// These wrap SvelteKit's navigation for the screens: a caller passes a path it already resolved, and the drawer's
// `/now`, `/line` and `/now/deck` are shallow URLs (their routes only serve a cold load, ColdDrawer), so they are written as is.
/* eslint-disable svelte/no-navigation-without-resolve */

/** AR-31: Back or Forward onto an entry the guard redirects lands on the right page, but SvelteKit writes no history
 *  for a popped move, so the entry would keep the finished moment's URL. The group layouts call this to write the URL
 *  the page landed on; a shallow entry pops to its own URL, kept in Kit's `sveltekit:pageurl` state. */
export function useLandedUrl(): void {
	afterNavigate(({ type, to }) => {
		if (type !== 'popstate' || !to) return;
		const popped = (history.state as Record<string, string> | null)?.['sveltekit:pageurl'] ?? location.href;
		if (to.url.href !== popped) replaceState(to.url, page.state);
	});
}

/** AR-30: join done, the song ended, left, removed, the night over. Back never reaches the moment again. */
export const finishMoment = (url: string): Promise<void> => goto(url, { replaceState: true });

/** #5515: while you sing, the Now bar opens the Singing sheet over the page it is on, a shallow entry, so the real
 *  page stays under it and closing it is Back. */
export const openSinging = (): void => pushState('', { singing: true });

/** #5495: the Singing sheet's ✕ or swipe down. Over a page, Back; on `/turn` (your turn opened it, or a cold load)
 *  nothing of this visit is under it, so home takes its entry. */
export function closeSinging(): void {
	if (page.state.singing) return history.back();
	markSheetMove();
	void goto('/', { replaceState: true });
}

/** A sheet over the Singing overlay, or over Now in place (ENC-NGW-003), keeps its mark, so closing the sheet lands on
 *  it again. */
const keepSinging = () => ({
	...(page.state.singing ? { singing: true } : {}),
	...(page.state.nowv ? { nowv: true } : {})
});

/** ENC-NGW-003: the band's song or ⌃ grows Now over the canvas's centre column, a shallow entry on this same URL, so
 *  Back, ✕ and Escape close it and the route never changes to `/turn`. */
export const openNowInPlace = (): void => {
	if (!page.state.nowv) pushState('', { nowv: true });
};
/** A cold one (`openNowInPlaceCold`) has nothing of this visit under it, so home takes its entry, as a cold drawer's. */
export const closeNowInPlace = (): void => {
	if (!page.state.nowv) return;
	if (page.state.cold) return void goto('/', { replaceState: true });
	history.back();
};

/** AR-32: a sheet over this page; `path` is its own URL, or '' for one with none. Back closes it. */
export const openSheet = (path: string, sheet: string): void => pushState(path, { sheet, ...keepSinging() });

/** G-14: New playlist, or Rename for list `id`, a sheet on this page's own URL. Back closes it; a cold load never
 *  reopens it. On the canvas it is a centre page with its own URL instead (#6047, spot-playlist-name). */
export function openPlaylistName(id?: string): void {
	if (!layout.canvas) return pushState('', { sheet: 'playlist-name', ...(id ? { playlist: id } : {}) });
	pushTo(id ? resolve('/(client)/playlists/[id]/name', { id }) : resolve('/(client)/playlists/new'));
}

/** G-14 in song mode, from G-15's New playlist: the new list gets `song` first. `saveCold` says G-15 came from a cold
 *  load, so there is no song sheet under it to go back to. */
export const openPlaylistNameFor = (song: string, saveCold: boolean): void =>
	pushState('', { sheet: 'playlist-name', song, ...(saveCold ? { saveCold: true } : {}) });

/** ENC-NGW-008: on the canvas Save and Sing it with someone are centre pages, pushed with their own URLs. */
const savePage = (song: string): string => resolve('/(client)/search/song/[mediaId]/save', { mediaId: song });
function duetPage(song: string, turn?: string): string {
	const href = resolve('/(client)/search/song/[mediaId]/duet', { mediaId: song });
	return turn ? `${href}?turn=${encodeURIComponent(turn)}` : href;
}

/** G-15: Save to playlist for `song`, at its shallow `/save/[mediaId]` over the song sheet. Back returns to it. On the
 *  canvas, the Save page. */
export function openSaveSheet(song: string): void {
	if (layout.canvas) return pushTo(savePage(song));
	pushState(`/save/${encodeURIComponent(song)}`, { sheet: 'save', song });
}

/** A cold load's sheet, on its own entry. The callers run in `afterNavigate`'s `enter`, which Kit 2.68 calls before
 *  its router is up: `replaceState` there breaks Kit's contract, and a dev build throws "Cannot call replaceState(...)
 *  before router is initialized" and opens nothing (#3556). Kit marks the router up in the same turn, so one
 *  microtask later the write is allowed. */
const writeOnLoad = (state: App.PageState): void => queueMicrotask(() => replaceState('', state));

/** G-10: a cold load of `/song/[mediaId]`: the song sheet opens on this same entry over Discover (AR-32). */
export const openSongSheetCold = (song: string): void => writeOnLoad({ sheet: 'song', song, cold: true });

/** G-10: a cold load of `/song/[mediaId]/report`: Report opens on this same entry over Discover (AR-32). */
export const openReportSheetCold = (song: string): void => writeOnLoad({ sheet: 'report', song, cold: true });

/** ENC-NGW-003 (#6040): a cold load of `/now` on the canvas is Now in place on this same entry over Discover. */
export const openNowInPlaceCold = (): void => writeOnLoad({ nowv: true, cold: true });

/** On the canvas, a cold sheet URL becomes its centre page on the same entry, so Back still leaves the app's entry. */
function toPageOnLoad(href: string): void {
	queueMicrotask(() => void goto(href, { replaceState: true }));
}

/** G-15: a cold load of `/save/[mediaId]`: the sheet opens on this same entry over Discover (AR-32); on the canvas,
 *  the Save page. */
export function openSaveSheetCold(song: string): void {
	if (layout.canvas) return toPageOnLoad(savePage(song));
	writeOnLoad({ sheet: 'save', song, cold: true });
}

/** AR-32: a sheet that takes the open sheet's place (G-10 → Report), so Done or Back returns to the page beneath. It
 *  keeps the song it is about, and a cold load's mark. */
export const swapSheet = (path: string, sheet: string, song?: string): void =>
	replaceState(path, { sheet, ...(song ? { song } : {}), ...(page.state.cold ? { cold: true } : {}) });

/** AR-32: close a sheet whose page has a URL of its own under it (G-04 over `/join/[code]`), resolving once its entry
 *  is gone. A cold one, opened on that page's own entry, gives the entry back to `path`, the page's URL. */
export function closeSheetTo(path: string): Promise<void> {
	if (page.state.cold) {
		replaceState(path, {});
		return Promise.resolve();
	}
	return new Promise((done) => {
		addEventListener('popstate', () => setTimeout(done), { once: true });
		history.back();
	});
}

/** G-24 §6: Report a lyrics problem over `/turn` for `song`, a shallow state with no URL of its own. */
export const openReportHere = (song: string): void => pushState('', { sheet: 'report', song, ...keepSinging() });

/** G-24 from the Song page or Now: on the canvas Report is a centre page of its own (ENC-NGW-008), pushed with its
 *  URL, and so is Now's on the phone (ENC-NGNOW-007); the Song page's elsewhere is the sheet, as `openReportHere`. */
export function openReport(song: string, from?: 'now'): void {
	if (!layout.canvas && !from) return openReportHere(song);
	const href = resolve('/(client)/song/[mediaId]/report', { mediaId: song });
	pushTo(from ? `${href}?from=${from}` : href);
}

/** G-26: Key and guide over Singing for `turn`, a shallow state with no URL of its own. */
export const openSoundHere = (turn: string): void => pushState('', { sheet: 'sound', turn, ...keepSinging() });

/** G-26 §1: a sheet whose moment has gone (the song ended under it) leaves its entry in place but empty, so neither
 *  Back nor Forward can reopen it. Over the Singing overlay the entry stays the overlay's. */
export const dropSheet = (): void => replaceState('', keepSinging());

/** #5515: the Singing overlay's entry with nothing of yours left to show on it (Forward onto it after the song):
 *  emptied, so the page under it is live again and Forward never reopens it. */
export const dropSinging = (): void => replaceState('', {});

/** G-10: a song's sheet at its shallow `/song/[mediaId]`, from a card (push), or in the place of the sheet already
 *  open (`replace`: an alternative inside the song sheet, the Surprise me card), so Back returns to the page beneath.
 *  A cold sheet's `cold` mark carries over, so closing still lands on home. */
export function openSongSheet(id: string, replace = false): void {
	const path = `/song/${encodeURIComponent(id)}`;
	const state = { sheet: 'song', song: id, ...(replace && page.state.cold ? { cold: true } : {}) };
	if (replace) replaceState(path, state);
	else pushState(path, state);
}

/** G-28: Sing together at `/duet/[mediaId]`, in the song sheet's place (one sheet at a time), so Back returns to the
 *  page beneath; `push` for the declined toast's Ask someone else, over whatever page is up. A cold mark carries over.
 *  `turn`: Your song's own turn, already in the line, which the ask goes on (ENC-NGNOW-005). On the canvas, the Sing it
 *  with someone page, always pushed. */
export function openDuetSheet(id: string, push = false, turn?: string): void {
	if (layout.canvas) return pushTo(duetPage(id, turn));
	const path = `/duet/${encodeURIComponent(id)}`;
	const state = {
		sheet: 'duet',
		song: id,
		...(turn ? { turn } : {}),
		...(!push && page.state.cold ? { cold: true } : {})
	};
	if (push) pushState(path, state);
	else replaceState(path, state);
}

/** G-28: the invite `turnId` to answer, at `/duet/[mediaId]?invite=…`, in the drawer's place (G-20's banner), so Back
 *  returns to the page under the drawer. Wide, the side panel has no entry, so the sheet pushes its own. */
export function openInviteSheet(songId: string, turnId: string): void {
	const path = `/duet/${encodeURIComponent(songId)}?invite=${encodeURIComponent(turnId)}`;
	const state = { sheet: 'duet-invite', song: songId, invite: turnId };
	if (layout.canvas || !page.state.drawer) pushState(path, state);
	else replaceState(path, { ...state, ...(page.state.cold ? { cold: true } : {}) });
}

/** A cold load of `/duet/…` (AR-32): Discover renders and the sheet opens over it on this same entry. On the canvas, an
 *  ask (no invite) is the Sing it with someone page. */
export function openDuetCold(songId: string, invite: string | null): void {
	if (layout.canvas && !invite) return toPageOnLoad(duetPage(songId));
	writeOnLoad({ sheet: invite ? 'duet-invite' : 'duet', song: songId, ...(invite ? { invite } : {}), cold: true });
}

/** C-08 (ENC-NGSET-005): the screen whose row is open on Screens, or none. It rides on this entry's state and adds no
 *  entry of its own, so the row stays open when the shell swaps at a breakpoint and Back still leaves Screens. */
export const openScreenRow = (id: string | null): void =>
	replaceState('', { ...page.state, screen: id ?? undefined, addScreen: undefined });

/** C-08's Add a screen row open in place (AT-SET-17), the same way; it closes any screen's row. */
export const openAddScreenRow = (on: boolean): void =>
	replaceState('', { ...page.state, screen: undefined, addScreen: on || undefined });

/** A cold load of `/room/screens/{id}` (AR-32): Screens with that row open, on the load's own entry. */
export const openScreenRowCold = (id: string): void => writeOnLoad({ screen: id });

/** A cold load of `/room/screens/add`: Screens with Add a screen open in its row. */
export const openAddScreenRowCold = (): void => writeOnLoad({ addScreen: true });

/** C-09: Add a screen's sheet at its shallow `/room/screens/add` (AR-32), opened from People; Screens adds in its row. */
export const openAddScreen = (): void => openSheet('/room/screens/add', 'add-screen');

/** G-31 → G-32: the password sheet over Account, a shallow `/you/account/password` entry (AR-32). */
export const openPasswordSheet = (): void => pushState('/you/account/password', { sheet: 'password' });

/** The drawer part's own URL: `/now`, `/line`, or G-23's `/now/deck` (DL-BLD-205). */
const drawerPath = (at: DrawerPart): string => (at === 'line' ? '/line' : at === 'deck' ? '/now/deck' : '/now');

/** AR-33: the drawer at its part, on phone and tablet; its URL is `/now`, `/line` or `/now/deck`, and Back closes it.
 *  Wide it is the side panel (ENC-WIDE-002): layout state, no history entry, so the page beside it keeps Back; asked
 *  again for the part it shows, it closes. */
export function openDrawer(at: DrawerPart): void {
	if (layout.canvas) {
		// Closing goes through `closePanel`, so a panel that came from a drawer entry gives that entry back too.
		if (layout.panelOpen && layout.drawerAt === at) return closePanel();
		layout.drawerAt = at;
		layout.panelOpen = true;
		return;
	}
	pushState(drawerPath(at), { drawer: at });
}

/** G-23 (DL-BLD-205): On deck's Back shows the drawer's song card on the same entry, so the drawer's close still takes
 *  it back as before; a cold one stays cold. Wide, the panel's part. */
export function deckBack(): void {
	if (layout.canvas) {
		layout.drawerAt = 'song';
		return;
	}
	replaceState('/now', { drawer: 'song', ...(page.state.cold ? { cold: true } : {}) });
}

/** G-20 §6 (DL-BLD-192): Everyone or Mine. On the drawer's own `/line` entry it is written to `?view` in place, so a
 *  reload keeps it and Back is unchanged; anywhere else (the wide panel) it is layout state alone. */
export function showLineView(view: 'everyone' | 'mine'): void {
	layout.lineView = view;
	if (page.state.drawer !== 'line' || page.state.sheet || page.url.pathname !== '/line') return;
	replaceState(view === 'mine' ? '/line?view=mine' : '/line', page.state);
}

/** Wide: close the side panel, and the drawer entry under it when it came from one (a cold `/now`, a resize with the
 *  drawer up) and that entry is still the current one. */
export function closePanel(): void {
	layout.panelOpen = false;
	if (page.state.drawer && !page.state.sheet) closeOverlay();
}

/** The canvas: the drawer at The line is the Line pane (ENC-NGW-001), so the panel closes as `closePanel` does. A cold
 *  `/line` keeps its URL and its entry, the drawer state dropped, so the deep link (and `?view=mine`) survives with
 *  the pane open in the drawer's place, where any other cold drawer's close goes home (#6090). */
export function lineToPane(): void {
	if (page.state.cold && page.state.drawer === 'line' && !page.state.sheet) {
		layout.panelOpen = false;
		replaceState('', {});
		return;
	}
	closePanel();
}

/** Close the open drawer or sheet by taking its entry back, so Forward cannot re-open it either. A drawer opened by a
 *  cold load has nothing under it, so it is replaced by the home page instead (G-18 AT-04: no extra Back entry). */
export function closeOverlay(): void {
	// #5157: home is a new page under the closed overlay, so focus lands on its heading, not the page's top.
	if (page.state.cold)
		void goto('/', { replaceState: true }).then(() => {
			if (!document.activeElement || document.activeElement === document.body) focusPageHeading();
		});
	else if (page.state.drawer || page.state.sheet) history.back();
}

/** A cold load of a sheet's own URL (G-11's `/surprise`): the page beneath renders and the sheet opens in place, on
 *  this same entry, so closing it replaces the entry with home (as a cold drawer does). `more` is what the sheet is
 *  about (a fixture state's list or song). */
export function openSheetCold(sheet: string, more: Pick<App.PageState, 'playlist' | 'song'> = {}): void {
	writeOnLoad({ sheet, ...more, cold: true });
}

/** A sheet hands over to the drawer at its part, on the sheet's own entry (G-11's "Added · see the line"), so Back
 *  still returns to the page beneath. */
export function sheetToDrawer(at: 'song' | 'line'): void {
	if (layout.canvas) {
		// Wide: the sheet closes and the side panel opens beside the page, with no entry of its own.
		layout.drawerAt = at;
		layout.panelOpen = true;
		return closeOverlay();
	}
	replaceState(at === 'line' ? '/line' : '/now', { drawer: at, ...(page.state.cold ? { cold: true } : {}) });
}

/** A cold load of `/now`, `/line` or `/now/deck` (G-18, G-23): the drawer opens in place, on this same entry. */
export function openDrawerCold(at: DrawerPart): void {
	replaceState('', { drawer: at, cold: true });
}

/** H-05 §6: the Room sheet over the drawer, a shallow `/now` entry of its own. A cold drawer has nothing under it, so
 *  the sheet takes its entry instead of pushing one (`/now?room=1` cold-loads this way too). */
export function openRoomSheet(): void {
	// On the Now page the sheet is over Now, with no drawer under it.
	const drawer = page.state.drawer ?? (onNowPage() ? undefined : 'song');
	const under = drawer ? { drawer } : {};
	if (page.state.cold) replaceState('', { ...under, sheet: 'room', cold: true });
	else pushState('/now', { ...under, sheet: 'room' });
}

/** A phone's `/now` is the Now page (ENC-NGNOW-001), not the drawer's shallow entry: sheets there sit over Now. */
export function onNowPage(): boolean {
	return !layout.canvas && page.route.id === '/(client)/now';
}

/** H-07-AT-03: a cold `/line?row=<turnId>` is the drawer at The line on this entry, as `/line`, and the row sheet over
 *  it on an entry of its own, so Back closes the sheet and leaves the drawer. `closeRoomSheet` closes it. */
export function openRowSheetCold(row: string): void {
	replaceState('/line', { drawer: 'line', cold: true });
	pushState(`/line?row=${encodeURIComponent(row)}`, { drawer: 'line', sheet: 'row', row });
}

/** C-22 §1: a sheet that takes the Room sheet's place on its entry, still over the drawer. */
export function roomSheetTo(sheet: string): void {
	// A cold wide Room sheet has no drawer under it (#3522), so the sheet in its place has none either.
	// So has one over the Now page.
	const bare = (page.state.cold || onNowPage()) && !page.state.drawer;
	const drawer = bare ? {} : { drawer: page.state.drawer ?? 'song' };
	replaceState('', { ...drawer, sheet, ...(page.state.cold ? { cold: true } : {}) });
}

/** H-05 §6: ‹, and on phone ×, the scrim and Escape too: back to the drawer beneath (H-05-AT-12); the same for a
 *  sheet that took the Room sheet's place (`roomSheetTo`). C-22 opened from the C-01 hub goes back to the hub.
 *  shortcut: §6 has × and the scrim close the drawer as well; AT-12 wants Escape back on Room ›, and the sheet can't
 *  tell them apart, so all three go back to the drawer until the spec settles. */
export function closeRoomSheet(): void {
	// A cold Room sheet over Now (`/now?room=1`) leaves Now on its entry.
	// Later sheets over it push entries of their own, and a reload doesn't reopen it.
	if (page.state.cold && !page.state.drawer && onNowPage()) replaceState('/now', {});
	// A cold wide Room sheet has no drawer under it (#3522): closing it closes the overlay, home.
	else if (page.state.cold && !page.state.drawer) closeOverlay();
	else if (page.state.cold) replaceState('', { drawer: page.state.drawer ?? 'song', cold: true });
	else if (page.state.sheet) history.back();
}

/** H-05 §6: a row of the Room sheet or a card button leaving for a page: the top shallow entry is replaced, so Back
 *  from a sheet's row (Host controls) lands on the drawer, and from the drawer's own button on the page under it. */
export const leaveDrawer = (href: string): Promise<void> => goto(href, { replaceState: true });

/** G-19 §6: a tab to one of the three places. A sheet or the drawer over the page closes as it goes: its shallow
 *  entry is replaced, so Back returns to the page beneath and never re-opens the overlay. On that exact path already,
 *  nothing happens. Resolves whether it moved. */
export async function goToPlace(href: string): Promise<boolean> {
	// #5615: the Singing overlay too, whose tabs stay live under it: a tab replaces its entry, so Back never reopens it.
	const overlay = !!(page.state.drawer || page.state.sheet || page.state.singing);
	if (!overlay && page.url.pathname === href) return false;
	await goto(href, { replaceState: overlay });
	return true;
}

/** AR-34: the layout's sheet host, called once by the shell. While a confirm or event sheet shows (it holds Back
 *  itself, `holdBack`), Back closes the newest in place and the URL stays, because it never had an entry of its own.
 *  shortcut: only a Back within the app can be held; on a page opened cold, with nothing of the app's under it, Back
 *  leaves as the browser does. */
export function useSheetHost(): void {
	beforeNavigate((nav) => {
		if (nav.type === 'popstate' && closeNewest()) nav.cancel();
	});
	// Kit pops a shallow entry (the drawer's, a sheet's) without beforeNavigate: the sheet closes and the entry
	// returns, so Back never takes the drawer out from under it (C-24-AT-03).
	$effect(() => {
		const onPop = (e: PopStateEvent) => {
			const back = closeOnShallowPop(e.state);
			if (back) history.go(back);
		};
		addEventListener('popstate', onPop);
		return () => removeEventListener('popstate', onPop);
	});
}
