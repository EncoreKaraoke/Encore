// The phone's words for the kit parts that take theirs as a prop (#5852): one set per part, shared by its screens
// and its gallery, so a part's strings are written once.
import type { CheckWords } from '$lib/components/enc/checks/words';
import type { LineRowWords } from '$lib/components/enc/line-row/words';
import type { QrWords } from '$lib/components/enc/qr/qr';
import type { SlotWords } from '$lib/components/enc/singer/singer';
import type { SongRowWords } from '$lib/components/enc/song-row/words';
import type { KitWords } from '$lib/components/enc/kit-words';
import { t } from './index';
import { errorCopy } from './errors';
import { SEP } from './sep';

export const CHECK_WORDS: CheckWords = {
	...t.room.check,
	wait: t.state.conn.wait,
	areas: { screens: t.host.control.screens.label, sound: t.room.areas.sound }
};

export const QR_WORDS: QrWords = { ...t.qr, added: t.song.add.done };

export const SLOT_WORDS: SlotWords = { ...t.join.colour, taken: t.you.name.slotTaken };

export const SONG_ROW_WORDS: SongRowWords = { ...t.search.row, reveal: t.song.addLabel };

/** The words the shells hand the kit through context (`setKitWords`), for parts inside composite rows. */
export const KIT_WORDS: KitWords = {
	sheet: { close: t.state.close, dragClose: t.state.dragClose, offline: t.state.conn.chip },
	pushPage: { back: t.nav.back },
	songRow: { ...t.song.row, swipe: t.song.addLabel, more: t.song.more },
	confirm: {
		cancel: t.state.cancel,
		couldntSave: t.state.couldntSave,
		couldntSaveShort: t.state.couldntSaveShort,
		rateLimited: t.errors.rate_limited
	},
	infoPop: { about: t.state.about },
	tapOffline: t.state.conn.tapToast,
	loading: { label: t.state.loading.generic, slow: t.state.slow.title },
	toast: {
		undo: t.toast.undo,
		tryAgain: t.state.tryAgain,
		couldntSave: t.state.couldntSave,
		wait: t.state.conn.wait,
		onTv: t.toast.onTv,
		tooLate: t.toast.tooLate,
		songChanged: t.toast.why.songChanged
	},
	addButton: t.song.add,
	singer: t.singer,
	settingsRow: {
		saving: t.state.saving,
		saved: t.state.saved,
		couldntSave: t.state.couldntSave,
		couldntSaveShort: t.state.couldntSaveShort,
		tryAgain: t.state.tryAgain,
		less: t.settings.less,
		more: t.settings.more,
		lockAway: t.settings.lockAway,
		locked: (host) => `${t.host.locked.plateLead(host)}${SEP}${t.host.ask(host)}`,
		lockedToast: errorCopy
	}
};

export const LINE_ROW_WORDS: LineRowWords = {
	...t.line,
	gone: t.playlist.row.gone,
	songLabel: t.song.sheetLabel,
	cantMake: t.nowbar.cantMake,
	you: t.singer.you,
	heldLine: t.nowbar.held,
	tryAgain: t.state.tryAgain
};
