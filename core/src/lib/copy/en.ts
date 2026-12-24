// AR-35: every guest and shared string, grouped by surface and screen ID (01 §8.1, 02 §7 C1-C16).
// A key is defined once. A later PR that needs a missing key adds it in its own screen's group.
// Each area's words live in copy/phone/<area>.ts; this file puts them together, in the order `en` has always had, so
// code keeps importing `en` (and `t` from $lib/copy) as before. Relative imports only: server code loads it at runtime.
import { host } from './phone/host';
import { cheer, drawer, join, line, nowbar } from './phone/join';
import { room } from './phone/room';
import { confirm, qr, settings, toast } from './phone/sheets';
import { box, errors, fail, nav, notice, state } from './phone/shell';
import { browse, chips, crate, crates, discover, search, shame, shelf, song, surprise } from './phone/songs';
import { duet, singer, turn } from './phone/turn';
import { playlist, you } from './phone/you';
import { wide } from './phone/wide';
import { keepDots } from './sep';

// #3732: every " · " keeps its dot with the item before it when the line wraps (sep.ts).
export const en = keepDots({
	state,
	errors,
	nav,
	fail,
	box,
	notice,
	join,
	nowbar,
	drawer,
	line,
	cheer,
	room,
	host,
	song,
	discover,
	surprise,
	shelf,
	browse,
	crates,
	crate,
	search,
	shame,
	singer,
	turn,
	duet,
	toast,
	confirm,
	settings,
	qr,
	playlist,
	you,
	chips,
	wide
} as const);
