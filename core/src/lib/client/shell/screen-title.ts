// SC 2.4.2: each phone screen's `<title>`, which SvelteKit's route announcer reads on every move (#4686). The screen's
// own name from the catalogue, without the app's (OD-20). A sheet or the drawer opened over a page keeps that page's
// title: it is a dialog, announced by its own title when it takes focus.
// shortcut: a page about one thing (a crate, a playlist, a person) is titled by its kind; name it once a screen asks.
import { t } from '$lib/copy';

const TITLES: Record<string, () => string> = {
	'/(client)': () => t.nav.discover,
	'/(client)/browse/[shelf]': () => t.nav.discover,
	'/(client)/crates': () => t.crates.title,
	'/(client)/crates/[crateId]': () => t.room.crates.title,
	'/(client)/duet/[mediaId]': () => t.song.singTogether,
	'/(client)/line': () => t.line.title,
	'/(client)/now': () => t.drawer.nowPlayingVh,
	'/(client)/playlists': () => t.playlist.list.title,
	'/(client)/playlists/[id]': () => t.playlist.list.title,
	'/(client)/room': () => t.room.hub.title,
	'/(client)/room/crates': () => t.room.crates.title,
	'/(client)/room/crates/[crateId]': () => t.room.crates.title,
	'/(client)/room/crates/[crateId]/add': () => t.room.crates.title,
	'/(client)/room/host': () => t.host.ctl.title,
	'/(client)/room/people': () => t.room.people.title,
	'/(client)/room/people/[personId]': () => t.room.people.title,
	'/(client)/room/phases': () => t.room.phases.title,
	'/(client)/room/screens': () => t.room.screens.title,
	'/(client)/room/screens/[screenId]': () => t.room.screens.title,
	'/(client)/room/screens/add': () => t.room.addScreen.title,
	'/(client)/room/sound': () => t.room.areas.sound,
	'/(client)/room/turns': () => t.room.turns.title,
	'/(client)/room/tv/behind': () => t.room.behind.title,
	'/(client)/room/tv/lyrics': () => t.room.areas.lyrics,
	'/(client)/room/tv/screen': () => t.room.areas.onScreen,
	'/(client)/save/[mediaId]': () => t.playlist.save.title,
	'/(client)/search': () => t.discover.door,
	'/(client)/song/[mediaId]': () => t.nav.discover,
	'/(client)/song/[mediaId]/report': () => t.nav.discover,
	'/(client)/surprise': () => t.nav.discover,
	'/(client)/you': () => t.you.home.title,
	'/(client)/you/account': () => t.you.account.title,
	'/(client)/you/account/password': () => t.you.password.label,
	'/(client)/you/help': () => t.you.help.title,
	'/(client)/you/name': () => t.you.name.title,
	'/(client)/you/nights': () => t.you.nights.title,
	'/(client)/you/nights/[id]': () => t.you.night.title,
	'/(client)/you/phone': () => t.you.phone.title,
	'/(moment)/ended': () => t.state.ended.title,
	'/(moment)/join': () => t.join.code.title,
	'/(moment)/join/[code]': () => t.join.name.label,
	'/(moment)/join/[code]/login': () => t.join.login.cta,
	'/(moment)/removed': () => t.state.removed.label,
	'/(moment)/turn': () => t.turn.waiting.label
};

/** The `<title>` for a phone route id, or null (an error page) to keep the root layout's fallback. `own`: the title
 *  the page set for the screen it shows (`layout.screenTitle`), ahead of the route's. */
export function screenTitle(routeId: string | null, own: string | null = null): string | null {
	return own || (routeId && TITLES[routeId]?.()) || null;
}
