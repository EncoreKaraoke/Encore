// check-handoff (ENC-FND-013, PH-03). Plain Node or Bun, no dependencies. Run from core/:
//   node scripts/check-handoff.mjs [--body-file F] [--title T]  PR body and title, else $PR_BODY and $PR_TITLE
//   node scripts/check-handoff.mjs --write-ids <design>  refresh tests/parity/handoff-ids.json from a design-repo checkout
// Checks: (1) every ID cited in the PR body, test titles and pairs.ts is in the vendored ID list; (2) the pinned
// copy under tests/parity/design/, and the lean copy under tests/parity/design-lean/ while the lean pass runs
// (#3548), each match the sha256 lines in their own SOURCE; (3) a redesign PR's body (title starting `[ENC-`) names
// an ID (PH-03).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = join(dirname(fileURLToPath(import.meta.url)), '..');

const AT = /(?<![A-Za-z0-9-])[GHCSTA]-\d{2}-AT-\d{2}(?![A-Za-z0-9])/g;
const SCREEN = /(?<![A-Za-z0-9-])[GHCSTA]-\d{2}(?![A-Za-z0-9-])/g;
const REQ = /(?<![A-Za-z0-9-])(?:(?:AR|DS|API|D|TV|PH|QA|TVS|ADM-SH)-\d{2}|C-[A-Z]+-\d{2})[a-z]?(?![A-Za-z0-9-])/g;

/** Every ID in `text`, by kind. */
export function citedIds(text) {
	const at = text.match(AT) ?? [];
	const rest = text.replace(AT, ' ');
	return { acceptanceTests: at, screens: rest.match(SCREEN) ?? [], requirements: rest.match(REQ) ?? [] };
}

const KIND = { screens: 'screen ID', requirements: 'requirement ID', acceptanceTests: 'acceptance-test ID' };

/** One message per cited ID the vendored list doesn't have. */
export function unknownIds(text, ids, where) {
	const known = {
		screens: new Set(ids.screens),
		requirements: new Set(ids.requirements),
		acceptanceTests: new Set(ids.acceptanceTests)
	};
	const out = [];
	for (const [kind, list] of Object.entries(citedIds(text)))
		for (const id of new Set(list)) if (!known[kind].has(id)) out.push(`unknown ${KIND[kind]} ${id} (${where})`);
	return out;
}

/** PH-03: the PR body names at least one screen or requirement ID. */
export function bodyNamesAnId(body) {
	const c = citedIds(body);
	return c.screens.length + c.requirements.length + c.acceptanceTests.length > 0;
}

const walk = (dir) =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() && (e.name === 'node_modules' || e.name.startsWith('.'))
			? []
			: e.isDirectory()
				? walk(join(dir, e.name))
				: [join(dir, e.name)]
	);
const posix = (p) => p.split(sep).join('/');
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

/** Mismatches between the files under `designDir` and the `<sha256>  <path>` lines in its SOURCE. */
export function hashMismatches(designDir) {
	const pinned = new Map();
	for (const line of readFileSync(join(designDir, 'SOURCE'), 'utf8').split('\n')) {
		const m = line.match(/^([0-9a-f]{64}) {2}(.+)$/);
		if (m) pinned.set(m[2], m[1]);
	}
	if (pinned.size === 0) return ['SOURCE lists no sha256 lines'];
	const out = [];
	const onDisk = walk(designDir)
		.map((p) => posix(relative(designDir, p)))
		.filter((p) => p !== 'SOURCE');
	for (const p of onDisk) {
		if (!pinned.has(p)) out.push(`${p} is not in SOURCE`);
		else if (sha256(join(designDir, p)) !== pinned.get(p)) out.push(`${p} does not match its SOURCE hash`);
	}
	for (const p of pinned.keys()) if (!onDisk.includes(p)) out.push(`${p} is in SOURCE but missing`);
	return out;
}

const TITLE = /\b(?:test|it|describe)(?:\.[a-z]+)*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

/** Test titles under core/tests and core/src, and every pairs.ts, as [where, text] pairs. */
function testSources(core) {
	const files = ['tests', 'src']
		.filter((d) => existsSync(join(core, d)))
		.flatMap((d) => walk(join(core, d)))
		.filter((p) => !/[\\/]parity[\\/]design(-lean)?[\\/]/.test(p));
	const out = [];
	for (const p of files) {
		const where = posix(relative(core, p));
		if (p.endsWith(`${sep}pairs.ts`)) out.push([where, readFileSync(p, 'utf8')]);
		else if (/\.(test|spec)\.(ts|js|mjs)$/.test(p))
			for (const m of readFileSync(p, 'utf8').matchAll(TITLE)) out.push([where, m[2]]);
	}
	return out;
}

/** The ID list from a design-repo checkout: screens from the ID tables of docs/screens.md, the rest from implementation/. */
export function idsFromDesign(root) {
	const screens = new Set();
	let inIdTable = false;
	for (const line of readFileSync(join(root, 'docs', 'screens.md'), 'utf8').split('\n')) {
		if (/^\|\s*ID\s*\|/.test(line)) inIdTable = true;
		else if (!line.startsWith('|')) inIdTable = false;
		const m = inIdTable && line.match(/^\|\s*\*{0,2}([GHCSTA]-\d{2})\*{0,2}\s*\|/);
		if (m) screens.add(m[1]);
	}
	const impl = join(root, 'implementation');
	// 00-05, the screen and TV specs, and backlog.yaml (the issues' acceptance tests come from it).
	const specs = walk(impl).filter((p) => {
		const r = relative(impl, p);
		return r === 'backlog.yaml' || (r.endsWith('.md') && (/^0\d-/.test(r) || /^(screens|tv)[\\/]/.test(r)));
	});
	const requirements = new Set();
	const acceptanceTests = new Set();
	for (const p of specs) {
		// A screen with its own spec counts even when screens.md doesn't list it (S-11, GAPS R-7; A-25, OWN-4).
		const spec = /^screens[\\/][a-z]+[\\/]([GHCSTA]-\d{2})-/.exec(relative(impl, p));
		if (spec) screens.add(spec[1]);
		const c = citedIds(readFileSync(p, 'utf8'));
		c.requirements.forEach((id) => requirements.add(id));
		c.acceptanceTests.forEach((id) => acceptanceTests.add(id));
	}
	const sort = (s) => [...s].sort();
	return { screens: sort(screens), requirements: sort(requirements), acceptanceTests: sort(acceptanceTests) };
}

function main(argv) {
	const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
	const idsPath = arg('--ids') ?? join(CORE, 'tests', 'parity', 'handoff-ids.json');
	const writeFrom = arg('--write-ids');
	if (writeFrom) {
		const commit = execFileSync('git', ['-C', writeFrom, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
		const out = { source: { repo: 'EncoreKaraoke/EncoreUI-Assets', commit }, ...idsFromDesign(writeFrom) };
		writeFileSync(idsPath, JSON.stringify(out, null, '\t') + '\n');
		console.log(
			`check-handoff: wrote ${idsPath} (${out.screens.length} screens, ${out.requirements.length} requirements, ${out.acceptanceTests.length} acceptance tests)`
		);
		return 0;
	}
	const ids = JSON.parse(readFileSync(idsPath, 'utf8'));
	const bodyFile = arg('--body-file');
	const body = bodyFile ? readFileSync(bodyFile, 'utf8') : process.env.PR_BODY;
	const title = arg('--title') ?? process.env.PR_TITLE ?? '';
	const failures = [];
	if (body !== undefined) {
		failures.push(...unknownIds(body, ids, 'PR body'));
		// PH-03 binds redesign PRs only, and they are the ones titled [ENC-…].
		if (title.startsWith('[ENC-') && !bodyNamesAnId(body))
			failures.push('PH-03: the PR body names no screen or requirement ID');
	}
	for (const [where, text] of testSources(arg('--core') ?? CORE)) failures.push(...unknownIds(text, ids, where));
	failures.push(...hashMismatches(arg('--design') ?? join(CORE, 'tests', 'parity', 'design')));
	// The lean tree is checked whenever it is there; the last lean PR moves it into design/ and deletes it.
	const lean = arg('--design-lean') ?? join(CORE, 'tests', 'parity', 'design-lean');
	if (existsSync(lean)) failures.push(...hashMismatches(lean).map((f) => `design-lean: ${f}`));
	for (const f of failures) console.log(`check-handoff: ${f}`);
	console.log(
		failures.length
			? `check-handoff: ${failures.length} failure(s)`
			: `check-handoff: ok${body === undefined ? ' (no PR body given)' : ''}`
	);
	return failures.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
