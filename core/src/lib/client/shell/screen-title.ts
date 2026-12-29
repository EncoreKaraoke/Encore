// SC 2.4.2: each phone screen's `<title>`, which SvelteKit's route announcer reads on every move (#4686). The screen's
// own name from the catalogue, without the app's (OD-20). A sheet or the drawer opened over a page keeps that page's
// title: it is a dialog, announced by its own title when it takes focus.
// shortcut: a page about one thing (a crate, a playlist, a person) is titled by its kind; name it once a screen asks.
import { t } from '$lib/copy';

const TITLES: Record<string, () => string> = {
	'/(client)': () => t.nav.discover,
	'/(client)/browse/[shelf]': () => t.nav.discover,
	'/(client)/crates': () => t.crates.title,
	'/(client)/crates/[crateId]': () => t.host.control.crates.label,
	'/(client)/duet/[mediaId]': () => t.song.singTogether,
	'/(client)/line': () => t.host.control.line.label,
	'/(client)/now': () => t.drawer.nowPlayingVh,
	'/(client)/now/deck': () => t.turn.deck.label,
	'/(client)/now/cheers': () => t.cheer.pickerTitle,
	'/(client)/playlists': () => t.playlist.list.title,
	'/(client)/playlists/[id]': () => t.playlist.list.title,
	'/(client)/playlists/[id]/options': () => t.playlist.page.menu,
	'/(client)/playlists/[id]/name': () => t.playlist.name.titleRename,
	'/(client)/playlists/new': () => t.playlist.list.new,
	'/(client)/profile': () => t.nav.profile,
	'/(client)/profile/shelves': () => t.wide.shelves.title,
	'/(client)/room': () => t.room.hub.title,
	'/(client)/room/here': () => t.room.sheet.title,
	'/(client)/room/crates': () => t.host.control.crates.label,
	'/(client)/room/crates/[crateId]': () => t.host.control.crates.label,
	'/(client)/room/crates/[crateId]/add': () => t.host.control.crates.label,
	'/(client)/room/host': () => t.host.ctl.title,
	'/(client)/room/box': () => t.room.box.title,
	'/(client)/room/people': () => t.host.control.people.label,
	'/(client)/room/people/[personId]': () => t.host.control.people.label,
	'/(client)/room/phases': () => t.host.control.phases.label,
	'/(client)/room/screens': () => t.host.control.screens.label,
	'/(client)/room/screens/[screenId]': () => t.host.control.screens.label,
	'/(client)/room/screens/add': () => t.room.addScreen.title,
	'/(client)/room/sound': () => t.room.areas.sound,
	'/(client)/room/turns': () => t.room.turns.title,
	'/(client)/room/tv': () => t.room.hub.tvSound,
	'/(client)/room/tv/behind': () => t.room.behind.title,
	'/(client)/room/tv/lyrics': () => t.room.areas.lyrics,
	'/(client)/room/tv/screen': () => t.room.areas.onScreen,
	'/(client)/save/[mediaId]': () => t.song.saveTo,
	'/(client)/search': () => t.browse.search,
	'/(client)/search/artist/[name]': () => t.browse.search,
	'/(client)/search/song/[mediaId]': () => t.browse.search,
	'/(client)/search/song/[mediaId]/duet': () => t.duet.who.label,
	'/(client)/search/song/[mediaId]/save': () => t.song.saveTo,
	'/(client)/song/[mediaId]': () => t.nav.discover,
	'/(client)/song/[mediaId]/report': () => t.nav.discover,
	'/(client)/surprise': () => t.nav.discover,
	'/(client)/you': () => t.nav.you,
	'/(client)/you/account': () => t.you.account.title,
	'/(client)/you/account/password': () => t.you.password.titleSet,
	'/(client)/you/help': () => t.you.help.title,
	'/(client)/you/name': () => t.you.name.title,
	'/(client)/you/nights': () => t.you.nights.title,
	'/(client)/you/nights/[id]': () => t.you.night.title,
	'/(client)/you/song/[turnId]': () => t.turn.yours.title,
	'/(client)/you/sung': () => t.search.sungBefore,
	'/(client)/you/sung/[mediaId]': () => t.search.sungBefore,
	'/(moment)/ended': () => t.state.ended.title,
	'/(moment)/join': () => t.join.code.label,
	'/(moment)/join/[code]': () => t.join.name.label,
	'/(moment)/join/[code]/login': () => t.join.login.cta,
	'/(moment)/removed': () => t.state.removed.label,
	'/(moment)/turn': () => t.turn.waiting.label
};

/** The `<title>` for a phone route id, or null (an error page) to keep the root layout's fallback. */
export function screenTitle(routeId: string | null): string | null {
	return (routeId && TITLES[routeId]?.()) || null;
}
