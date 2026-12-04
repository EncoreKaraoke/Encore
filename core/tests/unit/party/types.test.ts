// ENC-FND-016 (01 §4.2, 02 §7, DL-BLD-11, AR-06): the shared view types in $lib/party/types, imported from a
// component under src/lib/components/enc/ and from src/lib/tv/, with no client, admin or server import.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import ts from 'typescript';
import { surfaceRules } from '../../../config/eslint-surfaces.mjs';

const core = resolve(import.meta.dir, '../../..');
const TYPES = resolve(core, 'src/lib/party/types.ts');

// Every view type the issue names, each given a value with the fields 01 §4.2 and the C-sections list.
const PROBE = `import type {
	Capability, CheckView, ListItemView, LockView, MyStatus, NowView, PersonView, Phase, ScreenView, Slot, SongState,
	SongView, TagView, TurnStatus, TurnView, TvNoticeView, TvTurnView, RoomSnapshot, RoomControl
} from '$lib/party/types';

const slot: Slot = 3;
const phase: Phase = 'late';
const state: SongState = 'held';
const status: TurnStatus = 'picking';
const can: Capability[] = ['yes', 'locked', 'offline', 'none'];
const person: PersonView = { id: 'sam', name: 'Sam', firstName: 'Sam', slot, here: true, away: false, isHost: false,
	joinedAt: '2026-12-05T22:00:00Z', awaySince: undefined, sungTonight: 1 };
const tag: TagView = { label: 'Ready', variant: 'ok' };
const song: SongView = { id: 'valerie', title: 'Valerie', artist: 'Amy Winehouse', year: 2007, durationSec: 233, state,
	duet: false, signColour: 'pink', tags: [tag] };
const item: ListItemView = { id: 'i1', place: 1, song };
const turn: TurnView = { id: 't1', place: 3, singer: person, partner: null, song, status, mine: true, etaMin: 10 };
const screen: ScreenView = { id: 'tv', name: 'Living room', main: true, shows: 'all', sync: 'behind', behindSec: 0.4,
	status: 'ok', removedBy: null, joinedAt: '2026-12-05T19:00:00Z' };
const now: NowView = { turnId: 't0', singer: person, partner: null, song, state: 'paused', startedAt: null, positionSec: 12,
	positionAt: '2026-12-05T22:40:00Z', durationSec: 233, pausedBy: person, keyShift: 0, guideLevel: 0.35,
	lyricsUrl: null, canKey: true };
const me: MyStatus = { kind: 'next', place: 1, etaMin: 3, leftSec: 40 };
const check: CheckView = { id: 'make', name: 'Songs can be made', state: 'not-ready', line: 'No worker is online.',
	fix: { label: 'Ask Ruth', action: 'admin.ask' }, askedAdmin: { by: 'Ruth', at: '21:40' }, hiddenFor: 'room' };
const lock: LockView = { by: person, away: { opensInMin: 3 } };
const tvTurn: TvTurnView = { id: 't2', singer: person, partner: person, song, place: 2, lastSong: true };
const notice: TvNoticeView = { id: 'n1', key: 'notice.skip', by: person, at: 'a', expiresAt: 'b' };
const control: RoomControl = 'skip';
const wire: RoomSnapshot['now'] = null;
export const all = [can, item, turn, screen, now, me, check, lock, tvTurn, notice, control, wire, phase];
`;

/** Type-checks `source` as if it were a file at `at`, against the real types.ts and contract. */
function typecheckAt(at: string, source = PROBE): string[] {
	const file = resolve(core, at);
	const options: ts.CompilerOptions = {
		strict: true,
		noEmit: true,
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		baseUrl: core,
		paths: { '$lib/*': ['src/lib/*'] },
		types: [],
		skipLibCheck: true
	};
	const host = ts.createCompilerHost(options);
	const read = host.readFile.bind(host);
	const exists = host.fileExists.bind(host);
	host.readFile = (f) => (resolve(f) === file ? source : read(f));
	host.fileExists = (f) => resolve(f) === file || exists(f);
	const program = ts.createProgram([file], options, host);
	return ts
		.getPreEmitDiagnostics(program)
		.map((d) => `${d.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
}

/** Each case builds a whole TypeScript program: about 2 s alone, past bun's 5 s default with 8 workers on 2 cores (#2237). */
const PROGRAM_MS = 20_000;

describe('$lib/party/types (ENC-FND-016)', () => {
	test.each(['src/lib/components/enc/probe.ts', 'src/lib/tv/probe.ts'])(
		'every view type type-checks when imported from %s',
		(at) => {
			expect(typecheckAt(at)).toEqual([]);
		},
		PROGRAM_MS
	);

	test(
		'a missing field is a type error, so the probe really checks the shapes',
		() => {
			const broken = PROBE.replace("joinedAt: '2026-12-05T22:00:00Z', ", '');
			expect(broken).not.toBe(PROBE);
			const errors = typecheckAt('src/lib/tv/probe.ts', broken);
			expect(errors.some((e) => e.includes('joinedAt'))).toBe(true);
		},
		PROGRAM_MS
	);

	test('types.ts imports nothing from client, admin or server code, and passes the AR-06 party lint', () => {
		const src = readFileSync(TYPES, 'utf8');
		const froms = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
		expect(froms.length).toBeGreaterThan(0);
		for (const f of froms) expect(f).not.toMatch(/\$lib\/(client|admin|server)\b|\.\.\//);
		const linter = new Linter({ cwd: core });
		const config: Linter.Config[] = [
			{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
			...surfaceRules
		];
		expect(linter.verify(src, config, { filename: TYPES })).toEqual([]);
		for (const at of ['src/lib/components/enc/x.ts', 'src/lib/tv/x.ts']) {
			const code = "import type { PersonView } from '$lib/party/types';\nexport type P = PersonView;";
			expect(linter.verify(code, config, { filename: resolve(core, at) })).toEqual([]);
		}
	});
});
