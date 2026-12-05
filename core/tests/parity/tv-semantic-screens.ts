// TVS-39 for the TV screens past T-02 (#2152): each one's semantic snapshot as a small field map per side, read the
// same way on both. T-02's richer rules (folded rows, the split hero) are tv-semantic.ts; these screens show the same
// words on both sides, so what is read must agree as it is.
import type { Page } from '@playwright/test';

/** One field: the first shown match's text, every shown match's text (`list`), or a chip's names joined by " & "
 *  (`names`, the selector inside each chip). Text is `innerText`, spaces collapsed; signs compare lower case. */
export interface Field {
	sel: string;
	list?: boolean;
	names?: string;
	lower?: boolean;
}

export type ScreenFields = Record<string, Field>;

/** The prototype's (tv.js) and the app's (screens/*.svelte) fields for one screen. */
export interface ScreenMap {
	proto: ScreenFields;
	app: ScreenFields;
}

export const TV_SCREEN_MAPS: Record<string, ScreenMap> = {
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
					const s = d.names ? all(d.names, e).map(text).join(' & ') : text(e);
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

/** The app side once it has drawn: every non-list field read, and two reads 300 ms apart agree (the socket's
 *  snapshot lands, the fit settles). The prototype draws its moment at once. */
export async function settledScreen(page: Page, screen: string, fields: ScreenFields): Promise<ScreenSnapshot> {
	let last = await readScreen(page, screen, fields);
	for (let i = 0; i < 20; i++) {
		await page.waitForTimeout(300);
		const now = await readScreen(page, screen, fields);
		const drawn = Object.values(now).some((v) => (Array.isArray(v) ? v.length : v));
		if (drawn && JSON.stringify(now) === JSON.stringify(last)) return now;
		last = now;
	}
	return last;
}
