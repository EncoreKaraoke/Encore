// QA-05 / TVS-39: the TV's behaviour-mode parity. Both sides are read into one semantic snapshot (the lit sign, the
// hero, the song line, the line's rows, Who's here), then compared with the 960 x 540 rules applied as rules: the
// app may show fewer chips and fewer line rows than the 1080 prototype (04 §3, R5), as long as what it shows is the
// prototype's first ones in order and the totals agree; T-02's hero is split ("Next up" over the names).
import type { Page } from '@playwright/test';

export interface TvSemantic {
	/** The one lit sign's word, lower case ("up next", "open"), or null. */
	sign: string | null;
	/** The big neon line: the next singer's names, or the empty lobby's line. */
	hero: string;
	/** The line under it before the hero ("Nice one, Theo", the mic-free sub), or null. */
	lead: string | null;
	/** "Title - Artist", "Picking another song", or ''. */
	song: string;
	/** Each shown row of the line: "Names: Title". */
	line: string[];
	/** Rows shown plus "+ n more". */
	lineTotal: number;
	/** Who's here: the headcount, and the chips' names as shown, in order. */
	hereCount: number | null;
	hereChips: string[];
}

/** Where each field lives on one side. A list field's item selector, then what to read inside each item. */
export interface TvSelectors {
	sign: string;
	hero: string;
	/** Stripped from the hero's front: the prototype's "Next up: " (the app draws it as its own line). */
	heroPrefix?: string;
	/** Joins the hero's matches: T-03's sign over two lines (' '), or a chip's names (' & '). */
	heroJoin?: string;
	lead: string;
	song: string;
	row: string;
	rowNames: string;
	rowTitle: string;
	/** The row title is what the room's screen reader says: its `aria-hidden` parts are left out, so a second copy
	 *  that is said reads twice (T-04's pill, which draws both looks' song, #3604). */
	rowTitleSaid?: boolean;
	lineMore: string;
	hereCount: string;
	hereChip: string;
	chipName: string;
	/** The app shows the song alone (T-04, DL-OWN-24; T-02, DL-BLD-175), so the prototype's "Title - Artist" is read
	 *  to its title. */
	songTitleOnly?: boolean;
}

/** The 1080 prototype (tv.js). */
export const PROTO_TV: TvSelectors = {
	sign: '.signs .sg',
	hero: '.lb .l .neon',
	heroPrefix: 'Next up: ',
	lead: '.lb .l > p.t-name.t-sec',
	song: '.lb .l > p.t-name:not(.t-sec)',
	row: '[data-line] .qi',
	rowNames: '.chip .nm',
	rowTitle: '.st',
	lineMore: '[data-linemore]',
	hereCount: '.here [data-here], .here .howmany',
	hereChip: '.here .chips-row .chip',
	chipName: '.nm',
	// DL-BLD-175 (intended diff): T-02's song line is the title alone, so the prototype's "Title - Artist" is read to it.
	songTitleOnly: true
};

/** A field a screen doesn't have. */
const NONE = ':not(*)';

/** The app's TV at 960: Between (T02Between, TvBetween, TvHeader). #6052 (intended diff): no sign, lead or roster;
 *  Then's chips are the line's rows, named only, and the room is the header's "n here". */
export const APP_TV: TvSelectors = {
	sign: NONE,
	hero: '[data-tv-between] [data-box="name"]',
	lead: NONE,
	song: '[data-tv-between] [data-song-meta] .ti',
	row: '[data-tv-between] .then [role="listitem"]',
	rowNames: '.name',
	rowTitle: NONE,
	lineMore: '[data-tv-between] .then .more',
	hereCount: '[data-tv-header] .cnt',
	hereChip: NONE,
	chipName: NONE
};
const none = { sign: NONE, lead: NONE, row: NONE, rowNames: NONE, rowTitle: NONE, lineMore: NONE, hereCount: NONE };

/** T-03 Song intro: the last-song sign, the singers' sign, "Now singing", the song, and Then's chips (or the room
 *  song's) as the chips. */
export const PROTO_T03: TvSelectors = {
	...none,
	sign: '.sg.lastsong',
	hero: '.intro .neon',
	lead: '.intro > p.t-name.t-sec',
	song: '.intro > p.t-name:not(.t-sec)',
	hereChip: '.intro .chips-row .chip',
	chipName: '.nm'
};
export const APP_T03: TvSelectors = {
	...none,
	sign: '.last [data-lit]',
	hero: '[data-region="sign"] .word',
	lead: '.intro .kicker',
	song: '.intro .song',
	hereChip: '[data-then-chip], [data-room-chip]',
	chipName: '.name'
};

/** T-04 Singing: who sings, the song, and the bottom band's Next up as the line's one row (else its sentence as the
 *  lead: nobody next, the last song). */
export const PROTO_T04: TvSelectors = {
	...none,
	hero: '.top .chip .nm',
	heroJoin: ' & ',
	lead: '[data-next]:not(:has(.chip)) .nu',
	song: '.top .song-t',
	row: '[data-next]:has(.chip)',
	rowNames: '.chip .nm',
	rowTitle: '.st',
	hereChip: NONE,
	chipName: NONE,
	songTitleOnly: true
};
/** #6054 (intended diff): the next-gen T-04 is one header (DL-BLD-331), with no bottom band, so there is no Next up
 *  row or sentence; who comes next shows as Get ready in the last 20 s (or "Then <name>" when D-44 next is always). */
export const APP_T04: TvSelectors = {
	...none,
	hero: 'header.band [data-band-chip] .name',
	heroJoin: ' & ',
	song: 'header.band [data-song-meta] .ti',
	hereChip: NONE,
	chipName: NONE
};

/** Reads one side. Hidden elements (folded rows, a dropped line) don't count: the snapshot is what the room sees. */
export function readTv(page: Page, sel: TvSelectors): Promise<TvSemantic> {
	return page.evaluate((s) => {
		// checkVisibility, not offsetParent: the TV's scenes sit in fixed layers, where offsetParent is always null.
		const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true });
		const all = (q: string, root: ParentNode = document) => [...root.querySelectorAll(q)].filter(shown);
		const text = (e: Element | undefined) => (e ? (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim() : '');
		// The app draws the artist as the title's `::after` (data-artist), which innerText leaves out.
		const songOf = (e: Element | undefined) => {
			if (!e) return '';
			const bdi = e.querySelector<HTMLElement>('[data-artist]');
			return bdi ? `${text(bdi)}${bdi.dataset.artist ?? ''}`.trim() : text(e);
		};
		// The shown text with every aria-hidden part left out, each said copy in its own words.
		const saidParts = (n: Node): string[] =>
			n.nodeType === Node.TEXT_NODE
				? [n.textContent ?? '']
				: n instanceof Element && n.getAttribute('aria-hidden') !== 'true' && shown(n)
					? [...n.childNodes].flatMap(saidParts)
					: [];
		const said = (e: Element | undefined) => (e ? saidParts(e).join(' ').replace(/\s+/g, ' ').trim() : '');
		const title = (e: Element | undefined) => (s.rowTitleSaid ? said(e) : text(e));
		const first = (q: string) => all(q)[0];
		const more = (q: string) => Number(text(first(q)).match(/\d+/)?.[0] ?? 0);
		const hero = all(s.hero)
			.map(text)
			.join(s.heroJoin ?? ' ');
		const rows = all(s.row).map((r) => `${all(s.rowNames, r).map(text).join(' & ')}: ${title(all(s.rowTitle, r)[0])}`);
		const count = all(s.hereCount)
			.map((e) => text(e).match(/\d+/)?.[0])
			.find(Boolean);
		return {
			sign: text(first(s.sign)).toLowerCase() || null,
			hero: s.heroPrefix && hero.startsWith(s.heroPrefix) ? hero.slice(s.heroPrefix.length) : hero,
			lead: text(first(s.lead)) || null,
			song: s.songTitleOnly ? songOf(first(s.song)).split(' - ')[0] : songOf(first(s.song)),
			line: rows,
			lineTotal: rows.length + more(s.lineMore),
			hereCount: count ? Number(count) : null,
			hereChips: all(s.hereChip).map((c) => all(s.chipName, c).map(text).join(' & '))
		};
	}, sel);
}

/** Both snapshots as they must agree, the 960 rules applied (TVS-39):
 *  - each side's fit folds line rows and chips into "+ n more" by its own size, so the shown ones are compared as far
 *    as both show them (at least the first, which a fit always keeps, TVS-14), and the totals must agree;
 *  - T-02's left column drops "Nice one" first when it can't fit (TVS-14), so an app with no lead matches one;
 *  - at the doors (the warm-up's Open sign) the warm card says to pick one, so the app's mic-free hero has no "Pick a
 *    song on your phone" under it (#4657);
 *  - DL-OWN-23 (intended diff): Who's here is bubbles at every headcount, so a prototype crowd with no chips compares
 *    none;
 *  - DL-BLD-168 (intended diff): T-02's line card starts after the hero ("Then"), so the prototype's first row, the
 *    hero's own, is left out of its rows and its total;
 *  - DL-BLD-175 (intended diff): T-02's "Then" rows are names only, so where the app's row has no title the
 *    prototype's is read to its names (a picking row still says "Picking another song" on both);
 *  - DL-OWN-28 (intended diff, #5647): T-02 draws no "Then" title, no Who's here label and no "Add it on your phone"
 *    (the idea's plus says it). None is a snapshot field, and the freed height shows a row more, which the line's
 *    first-ones-in-order rule and its total already allow;
 *  - DL-BLD-314 (intended diff, #5585): T-04's bottom band has the padlock alone, only while a control is locked, where
 *    the prototype draws "Alex is host". The host chip is not a T-04 snapshot field (`hereChip` is NONE). */
export function at960(proto: TvSemantic, app: TvSemantic): [TvSemantic, TvSemantic] {
	const both = (p: readonly string[], a: readonly string[]) => Math.max(1, Math.min(p.length, a.length));
	const heroRow = (row: string | undefined) => !!proto.hero && !!row?.startsWith(`${proto.hero}: `);
	const then = heroRow(proto.line[0]) && !heroRow(app.line[0]);
	const names = (row: string) => row.slice(0, row.indexOf(': ') + 2);
	const rows = (then ? proto.line.slice(1) : proto.line).map((r, i) => (app.line[i]?.endsWith(': ') ? names(r) : r));
	const nLine = both(rows, app.line);
	// DL-OWN-23 (intended diff): the app's bubbles name everyone they show, the prototype's crowd bubbles no one.
	const nChips = proto.hereChips.length ? both(proto.hereChips, app.hereChips) : 0;
	const dropped =
		proto.lead?.startsWith('Nice one') || (proto.sign === 'open' && proto.lead === 'Pick a song on your phone');
	const lead = app.lead === null && dropped ? null : proto.lead;
	const lineTotal = then ? proto.lineTotal - 1 : proto.lineTotal;
	return [
		{ ...proto, lead, line: rows.slice(0, nLine), lineTotal, hereChips: proto.hereChips.slice(0, nChips) },
		{ ...app, line: app.line.slice(0, nLine), hereChips: app.hereChips.slice(0, nChips) }
	];
}
