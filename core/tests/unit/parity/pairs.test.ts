// ENC-FND-007: pairs.ts covers every screen spec (QA-01), and the generator reads the handoff's shapes.
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate } from '../../parity/generate-pairs';
import {
	BEHAVIOUR_ONLY_PROTOS,
	TV_EXTRA_PAIRS,
	VIEWPORTS,
	matrixOnlyRuns,
	runLabel,
	type Pair
} from '../../parity/harness';
import { PAIRS, SCREEN_IDS } from '../../parity/pairs';
import { designRoot } from '../../parity/serve';

describe('pairs.ts', () => {
	test('names every screen in the INDEX files (at least the 108) once, and pairs each of them', () => {
		expect(new Set(SCREEN_IDS).size).toBe(SCREEN_IDS.length);
		expect(SCREEN_IDS.length).toBeGreaterThanOrEqual(108);
		const paired = new Set(PAIRS.map((p) => p.screen));
		expect(SCREEN_IDS.filter((id) => !paired.has(id))).toEqual([]);
	});

	test('every prototype side is a page in the pinned copy, at known viewports', () => {
		for (const p of PAIRS) {
			if (p.proto) expect(existsSync(join(designRoot, p.proto.split(/[?#]/)[0])), p.proto).toBe(true);
			for (const v of p.viewports) expect(Object.keys(VIEWPORTS)).toContain(v);
			expect(p.mode).toBe(
				p.screen.startsWith('T-') || !p.proto || BEHAVIOUR_ONLY_PROTOS.has(p.proto) ? 'behaviour' : 'visual'
			);
		}
	});

	// TVS-39 at every `?at=` and `#T-xx/state`: each state the TV prototype's screen picker lists (tv.js SCREENS) and
	// each moment it loads (party.js's night and the crowd tiers) is drawn by at least one TV pair.
	test('the TV pairs reach every prototype state and every moment', () => {
		const tv = readFileSync(join(designRoot, 'prototypes/app/tv/tv.js'), 'utf8');
		const party = readFileSync(join(designRoot, 'prototypes/app/shared/party.js'), 'utf8');
		const screens = tv.slice(tv.indexOf('var SCREENS = ['), tv.indexOf('var META'));
		const str = "'(?:[^'\\\\]|\\\\.)*'";
		const row = new RegExp(`\\['(T-\\d{2})', ${str}, 'P\\d', \\[((?:\\['[a-z0-9]*', ${str}\\],? ?)+)\\]\\]`, 'g');
		const states = [...screens.matchAll(row)].flatMap(([, id, vars]) =>
			[...vars!.matchAll(/\['([a-z0-9]*)', /g)].map(([, v]) => (v ? `#${id}/${v}` : `#${id}`))
		);
		const night = /var night = \[([^\]]*)\]/.exec(party)![1]!.match(/[a-z0-9]+/g)!;
		const moments = [...night, ...[...tv.matchAll(/\['(crowd\d+)', /g)].map(([, m]) => m!)];
		expect(states.length).toBeGreaterThanOrEqual(43);
		expect(moments.length).toBeGreaterThanOrEqual(11);
		const protos = [...PAIRS, ...TV_EXTRA_PAIRS].filter((p) => p.screen.startsWith('T-')).map((p) => p.proto ?? '');
		const hashes = new Set(protos.map((p) => p.slice(p.indexOf('#'))));
		const ats = new Set(protos.map((p) => /[?&]at=([^&#]+)/.exec(p)?.[1]));
		expect(states.filter((s) => !hashes.has(s))).toEqual([]);
		expect(moments.filter((m) => !ats.has(m))).toEqual([]);
	});

	// #4819: a row's deep link (`row=`) names a turn in its moment, so the pair draws that row's sheet; only `nope`,
	// the gone sheet's own pair, names none.
	test("each deep-linked row is a turn in the pair's moment", () => {
		const linked = PAIRS.flatMap((p) => {
			const q = new URL(p.app ?? '/', 'http://x').searchParams;
			return q.has('row') && q.get('row') !== 'nope' ? [{ at: q.get('at') ?? 'arrive', row: q.get('row')! }] : [];
		});
		expect(linked.length).toBeGreaterThan(0);
		for (const { at, row } of linked) {
			const file = readFileSync(join('tests', 'fixtures', 'party', `${at}.json`), 'utf8');
			expect(file.includes(`"id": "${row}"`) || file.includes(`"id":"${row}"`), `${row} at ${at}`).toBe(true);
		}
	});
});

describe('generate', () => {
	const arch = `## 2. Route map
### 2.1 Client
| URL | Screen(s) | Kind | Prototype route | Notes |
|---|---|---|---|---|
| \`/join/[code]\` | G-01 name and colour | moment | \`#join-name\` | |
| \`/line\` | G-20 The line | drawer | \`#now/line\` | |
| \`/song/[mediaId]\` | G-10 Song sheet | sheet | \`#sheet/valerie\` | |
| (layout state) | S-09 waking, S-10 can't make songs | state | \`#waking\`, \`#cantmake\` | |
| \`/room/people/[personId]\` | C-11 Person | page | \`#person/priya\` | |
### 2.2 Admin (\`/admin\`)
| URL | Screen | Phone tab | Prototype |
|---|---|---|---|
| \`/admin/workers\` | A-07 | Box | \`#workers\` |
| \`/admin/workers/[workerId]\` | A-08; A-10 Test as a sheet \`?test\` | Box | \`#worker/stage-gpu\`, \`#test/stage-gpu\` |
### 2.3 TV
`;
	const specs: Record<string, string> = {
		'client/C-11-person.md':
			'## 2. Prototype reference\n| State | Prototype URL |\n|---|---|\n| You | `#person/me` |\n| Unknown | `#person/nobody` |\n## 3',
		'client/G-01-join.md':
			'## 2. Prototype reference\n| State | Prototype URL |\n|---|---|\n| Name | `?at=arrive#join-name` |\n## 3',
		'client/G-20-the-line.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Everyone | \`index.html?at=theo#now/line\` |
| Locked | \`#now/line\` + Dev › Lock everything |
| Yours | \`#now/line\` |
| Toasted | \`#upnow\` + Dev action that toasts |
| Sheet | \`#sheet/creep\` |
| Empty | \`?at=late#now/line\` after removing every song; \`?at=doors#now/line\` |
| Renamed | \`?at=jo#now/line\` typed and saved; \`?at=duet#now/line\` |
| Song type | \`?at=finale#now/line\`, any song type |
## 3. Layout`,
		'client/G-30-name.md': `## 2. Prototype reference
| State | Prototype | App |
|---|---|---|
| Default | \`?at=theo#join-name\` | \`?at=theo\` |
| Taken | \`#join-name/taken\` | \`/join/PINE42?at=theo&state=name-taken\` |
| Offline | \`?at=theo#join-name/off\` | Playwright offline |
| Saved | \`?at=theo#join-name/saved\` | \`/join/PINE42?at=theo\` + Save |
| Expired | \`#join-code/expired\` (app.js), or type \`PINE41\` | \`/join?state=code-expired\` |
## 3`,
		'client/G-24-youre-up.md': `## 2. Prototype reference
| State | Prototype URL | App URL |
|---|---|---|
| Singing | \`index.html?at=theo#singing\` · \`?at=finale#singing\` | \`/turn?at=theo&state=singing\` · \`/turn?at=finale\` |
| After-song | \`#singing\` → \`#confirm/endsong\` → End my song | \`/turn?at=finale&state=after-song\` |
| Unknown | \`#person/nobody\` → S-03 | \`/turn?at=theo\` |
## 3`,
		'client/S-01-connection-lost.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Waiting | \`?at=theo#next\` + Phone is offline |
| In the line | \`?at=theo#now/line\` → close + offline |
## 3`,
		'client/S-06-confirm.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Leave | \`index.html?at=theo#confirm/leave\` |
| No Undo | \`#confirm/delhist\` |
## 3`,
		'client/G-37-account.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Leave | \`?at=theo#confirm/leave\` |
## 3`,
		'client/S-10-cant-make-songs.md': `| Prototype | \`#cantmake\` · Dev › Song maker is off (box) · \`?at=theo\` |
## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Off | Dev › Song maker is off, then \`#cantmake\` |
## 3`,
		'admin/A-07-workers.md':
			'## 2. Prototype reference\n\n`?at=theo#workers`; offline `?dev=offline#workers`. Syntax: `?at=`.\n\n## 3',
		'admin/A-08-worker.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| GPU | \`?at=theo#worker/stage-gpu\` |
| CPU | \`#worker/kitchen-laptop\` |
| Missing | \`?dev=missing#worker/kitchen-laptop\` |
## 3`,
		'admin/A-10-test.md':
			'## 2. Prototype reference\n\n`?dev=testfail#test/stage-gpu`, `#test/kitchen-laptop`.\n\n## 3',
		'admin/A-25-tv-extras.md': 'P1 · Route `/admin/tv-extras` · More\n## 2. Prototype reference\nNone.\n## 3',
		'admin/A-26-banned-songs.md':
			'P1 · Route `/admin/banned-songs` · Songs\n## 2. Prototype reference\n\n**No parity pair.** The design mock is `explorations/x/admin.html` (`?empty=1`, `?sheet=add`).\n\nFixtures: `?state=banned-two` adds two.\n## 3',
		'tv/T-02-lobby.md':
			'## 2. Prototype reference\n| State | Prototype | App fixture |\n|---|---|---|\n| Next up | `?at=jo#T-02` | `/tv?at=jo&state=T-02` |\n## 3',
		'tv/T-13-board.md':
			'## 2. Prototype reference\n| State | Prototype |\n|---|---|\n| Board | `?at=theo#T-13` |\n## 3',
		'tv/T-15-shut-out.md':
			'## 2. Prototype reference\n| State | Prototype |\n|---|---|\n| Too many | `#T-15/toomany` |\n## 3',
		'tv/T-16-offline.md': '## 2. Prototype reference\n| State | Prototype |\n|---|---|\n| Retrying | `#T-16` |\n## 3'
	};

	test('reads tables, prose, Dev-only rows, the 01 §2 fallback and a screen with no prototype', () => {
		const root = mkdtempSync(join(tmpdir(), 'enc-pairs-'));
		try {
			for (const d of ['client', 'admin', 'tv'])
				mkdirSync(join(root, 'implementation', 'screens', d), { recursive: true });
			writeFileSync(join(root, 'implementation', '01-architecture.md'), arch);
			for (const [f, md] of Object.entries(specs)) writeFileSync(join(root, 'implementation', 'screens', f), md);
			const { ids, pairs } = generate(root);
			expect(ids).toEqual([
				'C-11',
				'G-01',
				'G-20',
				'G-24',
				'G-30',
				'G-37',
				'S-01',
				'S-06',
				'S-10',
				'A-07',
				'A-08',
				'A-10',
				'A-25',
				'A-26',
				'T-02',
				'T-13',
				'T-15',
				'T-16'
			]);
			// The prototype's `me` is this phone: the fixture's own singer, Sam. A missing id stays as it is.
			expect(pairs.filter((p) => p.screen === 'C-11').map((p) => p.app)).toEqual([
				'/room/people/sam?at=arrive&state=joined',
				'/room/people/nobody?at=arrive&state=joined'
			]);
			// A route param the hash doesn't carry comes from the fixture room.
			expect(pairs.find((p) => p.screen === 'G-01')?.app).toBe('/join/PINE42?at=arrive');
			const row = (screen: string) => pairs.filter((p) => p.screen === screen).map((p) => [p.name, p.proto, p.app]);
			expect(row('G-20')).toEqual([
				['Everyone', 'prototypes/app/client/index.html?at=theo#now/line', '/line?at=theo'],
				// With no `?at=`, `#now/line` adds Sam's four songs on the prototype's own night (C-24's line).
				['Yours', 'prototypes/app/client/index.html#now/line', '/line?at=arrive&state=joined,mine-seed'],
				// #2839: a phone pair naming no moment is the prototype's own night, arrive with Sam joined.
				['Sheet', 'prototypes/app/client/index.html#sheet/creep', '/song/creep?at=arrive&state=joined'],
				// #2840: the clause that needs an edit first is no pair; the row's other one is.
				// The prototype's doors and duet lines need fixture states on the app side (MOMENT_STATES).
				['Empty', 'prototypes/app/client/index.html?at=doors#now/line', '/line?at=doors&state=joined,mine-seed'],
				// A clause typed and saved first is a step, so no pair; its sibling still is (#2907).
				['Renamed', 'prototypes/app/client/index.html?at=duet#now/line', '/line?at=duet&state=before-fail'],
				// A plain "type" (a kind of song) is no typing step: the clause keeps its pair.
				['Song type', 'prototypes/app/client/index.html?at=finale#now/line', '/line?at=finale']
			]);
			// #2840: a table's App column wins: a bare query is on the state's route, a `state` the loader doesn't know
			// yet (`name-taken`) or a step ("Playwright offline") is no URL.
			expect(row('G-30')).toEqual([
				// The prototype's `?at=` joins as Sam first, so a state before joining is its hash alone; the app keeps it.
				['Default', 'prototypes/app/client/index.html#join-name', '/join/PINE42?at=theo'],
				['Taken', 'prototypes/app/client/index.html#join-name/taken', null],
				['Offline', 'prototypes/app/client/index.html?at=theo#join-name/off', null],
				// A URL plus a step isn't the state's URL.
				['Saved', 'prototypes/app/client/index.html?at=theo#join-name/saved', null],
				// `, or ` parts a row's ways in: the typed one is a step, the URL still pairs.
				['Expired', 'prototypes/app/client/index.html#join-code/expired', '/join?state=code-expired']
			]);
			// An App cell with a URL per reference pairs them in order; a row that walks from one reference to the next
			// is a step, so no pair, while a `→` to a result still pairs.
			expect(row('G-24')).toEqual([
				['Singing', 'prototypes/app/client/index.html?at=theo#singing', '/turn?at=theo&state=singing'],
				['Singing 2', 'prototypes/app/client/index.html?at=finale#singing', '/turn?at=finale'],
				['Unknown', 'prototypes/app/client/index.html#person/nobody', '/turn?at=theo']
			]);
			// S-01: "+ Phone is offline" is the harness's own offline step; a row that closes what it opens is no pair.
			expect(pairs.filter((p) => p.screen === 'S-01').map((p) => [p.name, p.step])).toEqual([['Waiting', 'offline']]);
			// The 01 §2 fallback keeps the hashes the spec's own Prototype row names (not S-09's `#waking` beside it), at
			// that row's moment, with its Dev switch as the pair's step.
			expect(pairs.filter((p) => p.screen === 'S-10').map((p) => [p.proto, p.app, p.step])).toEqual([
				['prototypes/app/client/index.html?at=theo#cantmake', '/?at=theo&maker=off&state=cantmake', 'makeoff']
			]);
			// S-06's confirms load their fixture state over You, at every width (ENC-WIDE); G-37's same hash keeps no URL,
			// the entry being S-06's alone.
			expect(row('S-06')).toEqual([
				['Leave', 'prototypes/app/client/index.html?at=theo#confirm/leave', '/you?at=theo&state=confirm-leave'],
				['No Undo', 'prototypes/app/client/index.html#confirm/delhist', '/you?at=arrive&state=joined,confirm-delhist']
			]);
			expect(pairs.find((p) => p.screen === 'S-06')?.viewports).toContain('w1440');
			expect(row('G-37')).toEqual([['Leave', 'prototypes/app/client/index.html?at=theo#confirm/leave', null]]);
			expect(row('A-07')).toEqual([
				['default', 'prototypes/app/admin/index.html?at=theo#workers', '/admin/workers?at=theo'],
				// The admin prototype's `?dev=` is the app's `?state=`.
				['offline', 'prototypes/app/admin/index.html?dev=offline#workers', '/admin/workers?state=offline']
			]);
			// The admin prototype with no `?at=` is `theo`, so a worker pair naming no moment or state loads that box.
			expect(row('A-08').map((r) => r[2])).toEqual([
				'/admin/workers/stage-gpu?at=theo',
				'/admin/workers/kitchen-laptop?at=theo',
				'/admin/workers/kitchen-laptop?state=missing'
			]);
			// A-10 is the `?test` sheet on A-08's route (01 §2.2).
			expect(row('A-10').map((r) => r[2])).toEqual([
				'/admin/workers/stage-gpu?state=testfail&test',
				'/admin/workers/kitchen-laptop?at=theo&test'
			]);
			expect(row('A-25')).toEqual([['no prototype', null, '/admin/tv-extras']]);
			// A spec saying "No parity pair" is behaviour-only too: its design mock's queries are no prototype states.
			expect(row('A-26')).toEqual([['no prototype', null, '/admin/banned-songs']]);
			expect(row('T-02')).toEqual([['Next up', 'prototypes/app/tv/index.html?at=jo#T-02', '/tv?at=jo&state=T-02']]);
			// #2840: a TV state the app reaches with an override has its own URL; T-16 is the lobby, then the harness
			// takes the page offline (#2914).
			expect(row('T-13')).toEqual([['Board', 'prototypes/app/tv/index.html?at=theo#T-13', '/tv?at=theo&role=board']]);
			expect(row('T-15')).toEqual([['Too many', 'prototypes/app/tv/index.html#T-15/toomany', '/tv?screen=too-many']]);
			expect(row('T-16')).toEqual([['Retrying', 'prototypes/app/tv/index.html#T-16', '/tv?state=T-02']]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

// #5753: the runs only the nightly makes, which pairs.spec.ts's guard holds a marked pair's marks against.
describe('matrixOnlyRuns', () => {
	const pair = (screen: string, viewports: Pair['viewports']): Pair => ({
		screen,
		name: 'x',
		proto: null,
		app: '/x',
		viewports,
		mode: 'visual'
	});
	const labels = (p: Pair) => matrixOnlyRuns(p).map(runLabel).sort();

	test('a bar screen with no PR axes: its 1024 and 1440 sizes, and all its 130 % and panel runs', () => {
		expect(labels(pair('G-23', ['p390', 'p320', 't768', 'w1280']))).toEqual(
			[
				'@t768 t130',
				'@w1024',
				'@w1024 panel',
				'@w1024 t130',
				'@w1280 panel',
				'@w1280 t130',
				'@w1440',
				'@w1440 panel',
				'@w1440 t130'
			].sort()
		);
	});

	test('a screen whose axes every PR runs: only the sizes the matrix adds, with their axes', () => {
		expect(labels(pair('G-18', ['p390', 'p320', 't768', 'w1280']))).toEqual(
			['@w1024', '@w1024 panel', '@w1024 t130', '@w1440', '@w1440 panel', '@w1440 t130'].sort()
		);
	});

	test('an admin pair names its own sizes, so the matrix adds none', () => {
		expect(labels(pair('A-06', ['p390', 'w1024', 'w1280']))).toEqual([]);
	});
});
