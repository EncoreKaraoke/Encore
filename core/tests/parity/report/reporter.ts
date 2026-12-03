// QA-07 / PH-03: writes parity-report/index.html after any run that includes the `parity` project, one section per
// pair with its screenshots, diff image and semantic diff. CI uploads the folder as an artifact.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { FullConfig, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { APP_SHOT, PAIR, PROTO_SHOT, SEMANTIC, type PairLabel } from './attach';
import { renderReport, STATUS_ORDER, type PairSection, type PairStatus } from './render';

const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');

type Attachment = TestResult['attachments'][number];
type Role = 'proto' | 'app' | 'diff';

/** Playwright's comparator writes the prototype as `-expected` (QA-04), so its three files map to the three roles. */
function roleOf(name: string): { role: Role; comparator: boolean } | undefined {
	if (name.endsWith('-expected.png')) return { role: 'proto', comparator: true };
	if (name.endsWith('-actual.png')) return { role: 'app', comparator: true };
	if (name.endsWith('-diff.png')) return { role: 'diff', comparator: true };
	if (name === PROTO_SHOT) return { role: 'proto', comparator: false };
	if (name === APP_SHOT) return { role: 'app', comparator: false };
	return undefined;
}

const STATUS: Record<ReturnType<TestCase['outcome']>, PairStatus> = {
	expected: 'passed',
	unexpected: 'failed',
	flaky: 'flaky',
	skipped: 'skipped'
};

function label(test: TestCase): PairLabel | undefined {
	const a = test.annotations.find((x) => x.type === PAIR)?.description;
	return a ? (JSON.parse(a) as PairLabel) : undefined;
}

/** A section being built, with the attachments still where Playwright left them. */
interface Group {
	section: PairSection;
	shots: Partial<Record<Role, { att: Attachment; comparator: boolean }>>;
}

export default class ParityReporter implements Reporter {
	private suite?: Suite;
	private out = '';

	constructor(private readonly options: { outputFolder?: string; project?: string } = {}) {}

	onBegin(config: FullConfig, suite: Suite): void {
		this.suite = suite;
		this.out = resolve(
			config.configFile ? dirname(config.configFile) : config.rootDir,
			this.options.outputFolder ?? 'parity-report'
		);
	}

	private tests(): TestCase[] {
		const project = this.options.project ?? 'parity';
		return (this.suite?.allTests() ?? []).filter((t) => t.parent.project()?.name === project);
	}

	private add(groups: Map<string, Group>, test: TestCase): void {
		const pair = label(test);
		const key = pair ? JSON.stringify([pair.screen, pair.name, pair.viewport]) : test.id;
		let g = groups.get(key);
		if (!g) {
			const heading = pair?.screen ?? test.title;
			g = { section: { heading, ...pair, status: 'skipped', parts: [], images: {} }, shots: {} };
			groups.set(key, g);
		}
		const status = STATUS[test.outcome()];
		if (STATUS_ORDER[status] < STATUS_ORDER[g.section.status]) g.section.status = status;
		// A failed or flaky test shows the attempt that failed, not the retry that passed.
		const result = test.results.findLast((r) => r.status !== 'passed' && r.status !== 'skipped') ?? test.results.at(-1);
		const skip = test.annotations.find((a) => a.type === 'skip')?.description;
		const errors = (result?.errors ?? []).map((e) => (e.message ?? e.value ?? '').replace(ANSI, '')).join('\n\n');
		g.section.parts.push({
			title: test.titlePath().slice(3).join(' › ') || test.title,
			status,
			note: status === 'skipped' ? skip : errors || undefined
		});
		for (const att of result?.attachments ?? []) {
			if (att.name === SEMANTIC && att.body) g.section.semantic ??= JSON.parse(att.body.toString('utf8'));
			const r = roleOf(att.name);
			const had = r && g.shots[r.role];
			// The comparator's files win over a spec's own shots: they are the ones the diff was made from.
			if (r && (!had || (r.comparator && !had.comparator))) g.shots[r.role] = { att, comparator: r.comparator };
		}
	}

	private copy(att: Attachment, name: string): string | undefined {
		const dest = join(this.out, 'img', name);
		try {
			mkdirSync(dirname(dest), { recursive: true });
			if (att.body) writeFileSync(dest, att.body);
			else if (att.path) copyFileSync(att.path, dest);
			else return undefined;
		} catch {
			return undefined;
		}
		return `img/${name}`;
	}

	onEnd(): void {
		const tests = this.tests();
		if (tests.length === 0) return;
		const groups = new Map<string, Group>();
		for (const test of tests) this.add(groups, test);
		rmSync(this.out, { recursive: true, force: true });
		mkdirSync(this.out, { recursive: true });
		const sections = [...groups.values()].map(({ section, shots }, i) => {
			for (const [role, shot] of Object.entries(shots) as [Role, { att: Attachment }][])
				section.images[role] = this.copy(shot.att, `${i}-${role}.png`);
			return section;
		});
		writeFileSync(join(this.out, 'index.html'), renderReport(sections, { generated: new Date().toISOString() }));
		console.log(`parity report: ${join(this.out, 'index.html')} (${sections.length} pairs)`);
	}

	printsToStdio(): boolean {
		return false;
	}
}
