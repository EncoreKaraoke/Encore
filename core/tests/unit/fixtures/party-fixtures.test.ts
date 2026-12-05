import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { at } from '$test';

// ENC-FND-004 (01 §7, AR-12): tests/fixtures/party/*.json are what scripts/fixtures-from-party.mjs makes from
// party.js, and they tell party.js's story. The story is read here straight from party.js, not from the script.

const DIR = at('tests/fixtures/party');
const SCRIPT = at('scripts/fixtures-from-party.mjs');
const PARTY = readFileSync(join(DIR, 'source', 'party.js'), 'utf8');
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

interface Entry {
	who: string;
	song: string;
	with?: string;
}
interface Ref {
	singerId: string;
}
interface Fixture {
	snapshot: {
		now: { singer: Ref; partner: Ref | null; songId: string } | null;
		turns: { singer: Ref; partner: Ref | null; songId: string }[];
		people: { singerId: string; here: boolean }[];
		recap: { people: number };
	};
}

function story(src: string, moment: string): { now: Entry | null; line: Entry[]; here: string[] } {
	const sandbox = { window: {} as { ENC_PARTY?: { at(id: string): unknown } }, location: { search: `?at=${moment}` } };
	runInNewContext(src, sandbox);
	return JSON.parse(JSON.stringify(sandbox.window.ENC_PARTY!.at(moment)));
}

const fromParty = (e: Entry) => [e.who, e.with ?? null, e.song];
const fromFixture = (t: { singer: Ref; partner: Ref | null; songId: string }) => [
	t.singer.singerId,
	t.partner?.singerId ?? null,
	t.songId
];

/** What the fixture says differently from party.js: the singer on stage, the line order, the headcount. */
function disagreements(src: string, moment: string, fixture: Fixture): string[] {
	const m = story(src, moment);
	const s = fixture.snapshot;
	const out: string[] = [];
	if (JSON.stringify(m.now && fromParty(m.now)) !== JSON.stringify(s.now && fromFixture(s.now)))
		out.push('singer on stage');
	if (JSON.stringify(m.line.map(fromParty)) !== JSON.stringify(s.turns.map(fromFixture))) out.push('line order');
	const here = s.people.filter((p) => p.here).length;
	if (m.here.length !== here || m.here.length !== s.recap.people) out.push('headcount');
	return out;
}

const committed = (name: string) => readFileSync(join(DIR, `${name}.json`), 'utf8');
/** The top level: the moments and, beside them, the whole song library a served room reads (#3020). */
const TOP = [...MOMENTS, 'library'];
/** Every file the script writes: those, and the songs and crates the fixture lists read (#3021). */
const FILES = [...TOP, 'lists/catalogue'];

function generate(): Map<string, string> {
	const out = mkdtempSync(join(tmpdir(), 'party-fixtures-'));
	const run = spawnSync(process.execPath, [SCRIPT, '--out', out], { encoding: 'utf8' });
	expect(run.status, run.stderr).toBe(0);
	return new Map(FILES.map((m) => [m, readFileSync(join(out, `${m}.json`), 'utf8')]));
}

test.each(MOMENTS)('%s: the fixture has the same singer on stage, line order and headcount as party.js', (moment) => {
	expect(disagreements(PARTY, moment, JSON.parse(committed(moment)))).toEqual([]);
});

test("C-07 (#3030): every moment's phases switch on their own, since the prototype's 22:05 or the moment's own clock", () => {
	// app.js `cr.phaseSince` is 22:05 at every moment; doors (7 pm) and arrive (10 pm) are earlier than that.
	const early: Record<string, string> = { doors: '2026-12-05T19:00:00.000Z', arrive: '2026-12-05T22:00:00.000Z' };
	for (const m of MOMENTS) {
		const room = JSON.parse(committed(m)).snapshot.room as { phaseMode?: string; phaseSince?: string };
		expect([m, room.phaseMode, room.phaseSince]).toEqual([m, 'auto', early[m] ?? '2026-12-05T22:05:00.000Z']);
	}
});

test('a party.js that reorders the line disagrees with the fixtures', () => {
	const theoLine = "E('jo', 'dancing-queen'), E('priya', 'shallow', 'mina'), E('sam', 'valerie')";
	expect(PARTY.split(theoLine)).toHaveLength(2);
	const swapped = PARTY.replace(
		theoLine,
		"E('priya', 'shallow', 'mina'), E('jo', 'dancing-queen'), E('sam', 'valerie')"
	);
	expect(disagreements(swapped, 'theo', JSON.parse(committed('theo')))).toEqual(['line order']);
});

test('running the script twice produces byte-identical output, and it is the committed fixtures', () => {
	const first = generate();
	const second = generate();
	expect(
		readdirSync(DIR)
			.filter((f) => f.endsWith('.json'))
			.sort()
	).toEqual(TOP.map((m) => `${m}.json`).sort());
	for (const m of FILES) {
		expect(second.get(m)).toBe(first.get(m)!);
		expect(committed(m)).toBe(first.get(m)!);
	}
});
