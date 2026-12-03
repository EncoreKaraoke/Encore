// The nextUpOf and etaOf tables in tests/unit/lib/party/derive.test.ts, printed as JSON from the pinned prototypes:
// tv.js nextOne() and app.js etaMin(), run at every party.js moment. Run from core/:
// `bun scripts/derive-tables-from-prototypes.mjs`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'parity', 'design', 'prototypes', 'app');
const read = (path) => readFileSync(join(APP, path), 'utf8');
const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
];

/** The source of `function name(…) {…}`, or of a one-line `var name = …;`. */
function grab(src, name) {
	const start = src.indexOf(`function ${name}(`);
	if (start < 0) {
		const line = src.match(new RegExp(`var ${name} = [^\\n]*;`));
		if (!line) throw new Error(`no ${name} in the prototype`);
		return line[0];
	}
	let depth = 0;
	for (let i = src.indexOf('{', start); i < src.length; i++) {
		if (src[i] === '{') depth++;
		else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
	}
	throw new Error(`${name} never closes`);
}

const tv = read('tv/tv.js');
const app = read('client/app.js');
const NEXT_ONE = ['same', 'singing', 'nextOne'].map((n) => grab(tv, n)).join('\n');
const ETA_MIN = ['secs', 'isMine', 'nextPick', 'songOf', 'etaMin'].map((n) => grab(app, n)).join('\n');

const next = {};
const eta = {};
for (const at of MOMENTS) {
	const ctx = { window: {}, location: { search: `?at=${at}` } };
	runInNewContext(read('shared/party.js'), ctx);
	runInNewContext(read('client/data.js'), ctx);
	const P = ctx.window.ENC_PARTY;
	const m = P.at(at);
	// The TV's useMoment() (tv.js) and the phone's applyMoment() (app.js), reduced to what these two read.
	const tvSt = { now: m.now, queue: m.line };
	const e = runInNewContext(`${NEXT_ONE}\nnextOne()`, { st: tvSt });
	next[at] = e ? `turn-${e.who}-${e.song}${e.again ? ' again' : ''}` : null;
	const d = ctx.window.ENC_DATA.moment(at);
	const appSt = { now: d.now, queue: d.queue, picks: d.picks.map((song) => ({ song, status: 'ready' })) };
	eta[at] = runInNewContext(`${ETA_MIN}\nst.queue.concat([null]).map(function (_, i) { return etaMin(i); })`, {
		st: appSt,
		S: P.songs
	});
}
console.log(JSON.stringify({ next, eta }));
