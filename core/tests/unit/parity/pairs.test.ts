// ENC-FND-007: pairs.ts covers every screen spec (QA-01), and the generator reads the handoff's shapes.
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate } from '../../parity/generate-pairs';
import { VIEWPORTS } from '../../parity/harness';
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
			expect(p.mode).toBe(p.screen.startsWith('T-') || !p.proto ? 'behaviour' : 'visual');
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
| (layout state) | S-10 can't make songs | state | \`#cantmake\` | |
### 2.2 Admin (\`/admin\`)
| URL | Screen | Phone tab | Prototype |
|---|---|---|---|
| \`/admin/workers\` | A-07 | Box | \`#workers\` |
### 2.3 TV
`;
	const specs: Record<string, string> = {
		'client/G-01-join.md':
			'## 2. Prototype reference\n| State | Prototype URL |\n|---|---|\n| Name | `?at=arrive#join-name` |\n## 3',
		'client/G-20-the-line.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Everyone | \`index.html?at=theo#now/line\` |
| Locked | \`#now/line\` + Dev › Lock everything |
| Sheet | \`#sheet/creep\` |
## 3. Layout`,
		'client/S-10-cant-make-songs.md': `## 2. Prototype reference
| State | Prototype URL |
|---|---|
| Off | Dev › Song maker is off, then \`#cantmake\` |
## 3`,
		'admin/A-07-workers.md':
			'## 2. Prototype reference\n\n`?at=theo#workers`; offline `?dev=offline#workers`. Syntax: `?at=`.\n\n## 3',
		'admin/A-25-tv-extras.md': 'P1 · Route `/admin/tv-extras` · More\n## 2. Prototype reference\nNone.\n## 3',
		'tv/T-02-lobby.md':
			'## 2. Prototype reference\n| State | Prototype | App fixture |\n|---|---|---|\n| Next up | `?at=jo#T-02` | `/tv?at=jo&state=T-02` |\n## 3'
	};

	test('reads tables, prose, Dev-only rows, the 01 §2 fallback and a screen with no prototype', () => {
		const root = mkdtempSync(join(tmpdir(), 'enc-pairs-'));
		try {
			for (const d of ['client', 'admin', 'tv'])
				mkdirSync(join(root, 'implementation', 'screens', d), { recursive: true });
			writeFileSync(join(root, 'implementation', '01-architecture.md'), arch);
			for (const [f, md] of Object.entries(specs)) writeFileSync(join(root, 'implementation', 'screens', f), md);
			const { ids, pairs } = generate(root);
			expect(ids).toEqual(['G-01', 'G-20', 'S-10', 'A-07', 'A-25', 'T-02']);
			// A route param the hash doesn't carry comes from the fixture room.
			expect(pairs.find((p) => p.screen === 'G-01')?.app).toBe('/join/PINE42?at=arrive');
			const row = (screen: string) => pairs.filter((p) => p.screen === screen).map((p) => [p.name, p.proto, p.app]);
			expect(row('G-20')).toEqual([
				['Everyone', 'prototypes/app/client/index.html?at=theo#now/line', '/line?at=theo'],
				['Sheet', 'prototypes/app/client/index.html#sheet/creep', '/song/creep']
			]);
			expect(row('S-10')).toEqual([['base route', 'prototypes/app/client/index.html#cantmake', null]]);
			expect(row('A-07')).toEqual([
				['default', 'prototypes/app/admin/index.html?at=theo#workers', '/admin/workers?at=theo'],
				['offline', 'prototypes/app/admin/index.html?dev=offline#workers', '/admin/workers']
			]);
			expect(row('A-25')).toEqual([['no prototype', null, '/admin/tv-extras']]);
			expect(row('T-02')).toEqual([['Next up', 'prototypes/app/tv/index.html?at=jo#T-02', '/tv?at=jo&state=T-02']]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
