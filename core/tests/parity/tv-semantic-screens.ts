// TVS-39 for the TV screens past T-02 (#2152): each one's semantic snapshot as a small field map per side, read the
// same way on both. T-02's richer rules (folded rows, the split hero) are tv-semantic.ts; these screens show the same
// words on both sides, so what is read must agree as it is.
import type { Page } from '@playwright/test';

/** One field: the first shown match's text, every shown match's text (`list`), or a chip's names joined by " & "
 *  (`names`, the selector inside each chip). Text is `innerText`, spaces collapsed; signs compare lower case.
 *  `chips`: a sentence with singer chips in it reads each chip as its names, without its avatar initial. */
export interface Field {
	sel: string;
	list?: boolean;
	names?: string;
	lower?: boolean;
	chips?: { chip: string; names: string };
}

/** A singer chip on each side: the prototype's `.chip` with `.nm` names, the app's TvChip with `.name` ones. */
const PROTO_CHIP = { chip: '.chip', names: '.nm' };
const APP_CHIP = { chip: '.chip', names: '.name' };

export type ScreenFields = Record<string, Field>;

/** The prototype's (tv.js) and the app's (screens/*.svelte) fields for one screen. */
export interface ScreenMap {
	proto: ScreenFields;
	app: ScreenFields;
}

export const TV_SCREEN_MAPS: Record<string, ScreenMap> = {
	// T-01 Attract: the sign (Open or Full), the hero, the QR's cover word, the code, the live line and the newcomer's
	// chip. The address line names the box (encore.local on the prototype, the test core's loopback origin here), so
	// it is not compared; attract.test.ts checks its copy.
	'T-01': {
		proto: {
			sign: { sel: '.at .copy > .sg', lower: true },
			hero: { sel: '.at h1.t-hero' },
			cover: { sel: '.at .qrplate .ovl' },
			code: { sel: '.at .rcode' },
			live: { sel: '.at .live' },
			newcomer: { sel: '.at .copy > .chip', names: '.nm' }
		},
		app: {
			sign: { sel: '.attract .copy .sign', lower: true },
			hero: { sel: '.attract h1.hero' },
			cover: { sel: '.attract .mount .ovl' },
			code: { sel: '.attract .code' },
			live: { sel: '.attract .live' },
			newcomer: { sel: '.attract .arriving .chip', names: '.name' }
		}
	},
	// T-05 Song being made: the singer's chip, the hero, the song, each step with its pill, the footer.
	'T-05': {
		proto: {
			singer: { sel: '.cen > .chip', names: '.nm' },
			hero: { sel: '.cen > h1.t-hero' },
			song: { sel: '.cen > p.t-name.t-sec' },
			steps: { sel: 'ol.steps li', list: true },
			footer: { sel: '.cen .rowwrap > p.t-body' }
		},
		app: {
			singer: { sel: '.making .col > .chip .chip', names: '.name' },
			hero: { sel: '.making h1.hero' },
			song: { sel: '.making p.song' },
			steps: { sel: '.making ol.steps li', list: true },
			footer: { sel: '.making p.foot' }
		}
	},
	// T-08 Test screen: the tone's title and line, the size check's kicker, its two sample lines and the smallest words.
	'T-08': {
		proto: {
			title: { sel: '.test .tone h1' },
			body: { sel: '.test .tone p.t-body' },
			kicker: { sel: '.test .sizes p.t-name' },
			current: { sel: '.test .sizes .ly.cur' },
			next: { sel: '.test .sizes .ly:not(.cur)' },
			smallest: { sel: '.test .sizes p.t-body' }
		},
		app: {
			title: { sel: '.test .tone h1.title' },
			body: { sel: '.test .tone p.body' },
			kicker: { sel: '.test .sizes p.kicker' },
			// A long line is two rows of base text (TV-08), each with its wipe copy; the base rows are the words.
			current: { sel: '.test .sizes [data-role="cur"] .ly-base', list: true },
			next: { sel: '.test .sizes [data-role="next"] .ly-base', list: true },
			smallest: { sel: '.test .sizes p.small' }
		}
	},
	// T-09 Phase change: the lit sign (none at peak), the phase word, its line, and who is up next with their song.
	'T-09': {
		proto: {
			sign: { sel: '.ph .signrow .sg', lower: true },
			word: { sel: '.ph .t-sign .neon' },
			sub: { sel: '.ph > p.t-name.t-sec' },
			nextSinger: { sel: '.ph .then .chip', names: '.nm' },
			nextSong: { sel: '.ph .then p.t-body:not(.t-sec)' }
		},
		app: {
			sign: { sel: '.phase .col > .sign', lower: true },
			word: { sel: '.phase h1.word' },
			sub: { sel: '.phase p.sub' },
			nextSinger: { sel: '.phase [data-region="next-up"] .chip', names: '.name' },
			nextSong: { sel: '.phase [data-region="next-up"] .title' }
		}
	},
	// T-06 Notice band: the band's sentence, a chip read as its name. (What it lies over is that screen's own pair.)
	'T-06': {
		proto: { band: { sel: '.band', chips: PROTO_CHIP } },
		app: { band: { sel: '[data-region="band"] .say', chips: APP_CHIP } }
	},
	// T-07 Tap for sound: the button. The body is the app's own (OD-18 keeps "Press OK on the remote"), and so is the
	// hero: "Sound is off", where the prototype's "Tap for sound" says what the button says (#4657).
	'T-07': {
		proto: { button: { sel: '.cen.state .btns button' } },
		app: { button: { sel: '.t07 button.action' } }
	},
	// T-10 Featured crate: who picked it, its name, its songs' titles, the footer, and the join panel's code.
	'T-10': {
		proto: {
			kicker: { sel: '.cr .l > p.t-name.t-sec' },
			name: { sel: '.cr .l .t-sign .neon' },
			songs: { sel: '.cr .songs .tcard b', list: true },
			footer: { sel: '.cr .rowwrap > p.t-body' },
			code: { sel: '.cr .qcol .rcode' }
		},
		app: {
			kicker: { sel: '.featured .kicker' },
			name: { sel: '.featured h1.name' },
			songs: { sel: '.featured [data-song-row] .song', list: true },
			footer: { sel: '.featured .footer' },
			code: { sel: '.featured .r .code' }
		}
	},
	// T-11 So far: the title, each card's words (a chip read as its name), and who is up next with their song.
	'T-11': {
		proto: {
			title: { sel: '.sf > .t-sign .neon' },
			cards: { sel: '.sf .sfrow .tcard', list: true, chips: PROTO_CHIP },
			nextSinger: { sel: '.sf .sfnext .chip', names: '.nm' },
			nextSong: { sel: '.sf .sfnext p.t-body:not(.t-sec)' }
		},
		app: {
			title: { sel: '.so-far h1.title' },
			cards: { sel: '.so-far .cards [data-recap-card]', list: true, chips: APP_CHIP },
			nextSinger: { sel: '.so-far [data-region="next-up"] .chip', names: '.name' },
			nextSong: { sel: '.so-far [data-region="next-up"] .next-title' }
		}
	},
	// T-12 Finale: the title, the card on show (a chip read as its name), and "n of N".
	'T-12': {
		proto: {
			title: { sel: '.fin > .t-sign .neon' },
			card: { sel: '.fin .reel .tcard', chips: PROTO_CHIP },
			pips: { sel: '.fin .pips .num' }
		},
		app: {
			title: { sel: '.fin h1.title' },
			card: { sel: '.fin .reel .slot:not([data-leaving])', chips: APP_CHIP },
			pips: { sel: '.fin .pips span' }
		}
	},
	// T-13 Up next board: the now card (or the mic-free card), and the Up next rows' singers and songs. The copy chip
	// names the screen, which the fixture calls "Kitchen" and the prototype "Kitchen tablet": not compared.
	'T-13': {
		proto: {
			now: { sel: '.bd .l > .tcard', chips: PROTO_CHIP },
			lineSingers: { sel: '.bd .qlist .qi .chip', list: true, names: '.nm' },
			lineSongs: { sel: '.bd .qlist .qi .st', list: true },
			code: { sel: '.bd .joinrow .rcode' }
		},
		app: {
			now: { sel: '.board .left > [data-card]', chips: APP_CHIP },
			lineSingers: { sel: '.board [data-line-row] .chip', list: true, names: '.name' },
			lineSongs: { sel: '.board [data-line-row] .song bdi, .board [data-line-row] .song em', list: true },
			code: { sel: '.board .join .code' }
		}
	},
	// T-14 Words only: the copy chip, and the sync chip while out of sync. (The lines run on each side's own clock.)
	'T-14': {
		proto: { chip: { sel: '.copychip' }, sync: { sel: '.syncchip' } },
		app: { chip: { sel: '.words .copychip' }, sync: { sel: '.words [data-sync]' } }
	},
	// T-15 Shut out: the hero and the line (who took it out, or how many screens are open).
	'T-15': {
		proto: { hero: { sel: '.cen.state h1.t-hero' }, body: { sel: '.cen.state p.t-body' } },
		app: { hero: { sel: '.shut-out h1.hero' }, body: { sel: '.shut-out p.body' } }
	},
	// T-16 Can't reach the box: the hero, the retry line and the join panel's code. The body and Still stuck lines are
	// the app's trimmed ones (EncoreUI-Assets#3): not compared until the prototype takes them.
	'T-16': {
		proto: {
			hero: { sel: '.lost h1.t-hero' },
			retry: { sel: '.lost [data-retry]' },
			code: { sel: '.lost .qcol .rcode' }
		},
		app: {
			hero: { sel: '.offline h1.hero' },
			retry: { sel: '.offline .retry' },
			code: { sel: '.offline .r .code' }
		}
	}
};

/** A field that joins rows (`list` on one side only) reads as one string on both. */
export const JOINED = new Set(['T-08.current', 'T-08.next']);

export type ScreenSnapshot = Record<string, string | string[] | null>;

/** Reads one side. Hidden elements don't count: the snapshot is what the room sees. */
export function readScreen(page: Page, screen: string, fields: ScreenFields): Promise<ScreenSnapshot> {
	return page
		.evaluate((f) => {
			const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true });
			const all = (q: string, root: ParentNode = document) => [...root.querySelectorAll(q)].filter(shown);
			const text = (e: Element) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim();
			const out: Record<string, string | string[] | null> = {};
			for (const [k, d] of Object.entries(f)) {
				const els = all(d.sel);
				const read = (e: Element) => {
					let s = d.names ? all(d.names, e).map(text).join(' & ') : text(e);
					// Each chip's own text (its avatar initial, then its names) reads as its names alone.
					if (d.chips)
						for (const c of all(d.chips.chip, e)) {
							const names = all(d.chips.names, c).map(text).join(' & ');
							s = s.replace(text(c), names).replace(/\s+/g, ' ').trim();
						}
					return d.lower ? s.toLowerCase() : s;
				};
				out[k] = d.list ? els.map(read) : els[0] ? read(els[0]) : null;
			}
			return out;
		}, fields)
		.then((snap) => {
			for (const k of Object.keys(snap))
				if (JOINED.has(`${screen}.${k}`)) {
					const v = snap[k];
					snap[k] = Array.isArray(v) ? v.join(' ') : v;
				}
			return snap;
		});
}

/** The app side once it has drawn: something read, every field the prototype shows (`want`) shown too, and two reads
 *  300 ms apart agree (the socket's snapshot lands, the fit settles). A field that comes late, as T-14's sync chip
 *  after 0.8 s of drift, is waited for; one that never comes is read as missing after 6 s. */
export async function settledScreen(
	page: Page,
	screen: string,
	fields: ScreenFields,
	want: ScreenSnapshot = {}
): Promise<ScreenSnapshot> {
	const has = (v: ScreenSnapshot[string] | undefined) => (Array.isArray(v) ? v.length > 0 : !!v);
	let last = await readScreen(page, screen, fields);
	for (let i = 0; i < 20; i++) {
		await page.waitForTimeout(300);
		const now = await readScreen(page, screen, fields);
		const drawn = Object.values(now).some(has) && Object.keys(want).every((k) => !has(want[k]) || has(now[k]));
		if (drawn && JSON.stringify(now) === JSON.stringify(last)) return now;
		last = now;
	}
	return last;
}
