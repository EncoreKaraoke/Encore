// ENC-FND-008 (QA-07, PH-03): the parity HTML report, one section per pair with both shots, the diff and the semantic diff.
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig, Suite, TestCase } from '@playwright/test/reporter';
import { APP_SHOT, PAIR, PROTO_SHOT, SEMANTIC } from '../../parity/report/attach';
import { renderReport, semanticDiff } from '../../parity/report/render';
import ParityReporter from '../../parity/report/reporter';

const dirs: string[] = [];
const tmp = () => {
	const d = mkdtempSync(join(tmpdir(), 'enc-parity-report-'));
	dirs.push(d);
	return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

type Att = { name: string; contentType: string; path?: string; body?: Buffer };
interface Fake {
	title: string;
	project?: string;
	outcome: ReturnType<TestCase['outcome']>;
	screen?: string;
	skip?: string;
	results?: { status: string; attachments: Att[]; errors?: { message: string }[] }[];
}

function fakeTest(f: Fake): TestCase {
	const annotations = [
		...(f.screen
			? [{ type: PAIR, description: JSON.stringify({ screen: f.screen, viewport: '390x844', mode: 'visual' }) }]
			: []),
		...(f.skip ? [{ type: 'skip', description: f.skip }] : [])
	];
	return {
		id: f.title,
		title: f.title,
		titlePath: () => ['', f.project ?? 'parity', 'pairs.spec.ts', f.title],
		parent: { project: () => ({ name: f.project ?? 'parity' }) },
		outcome: () => f.outcome,
		annotations,
		results: (f.results ?? []).map((r) => ({ errors: [], ...r }))
	} as unknown as TestCase;
}

function run(tests: TestCase[]): string {
	const root = tmp();
	const reporter = new ParityReporter();
	const suite = { allTests: () => tests } as unknown as Suite;
	reporter.onBegin({ configFile: join(root, 'playwright.config.ts'), rootDir: root } as FullConfig, suite);
	reporter.onEnd();
	return join(root, 'parity-report');
}

const sectionsOf = (html: string) =>
	[...html.matchAll(/data-pair="([^"]+)" data-status="([^"]+)"/g)].map((m) => [m[1], m[2]]);

function png(dir: string, name: string, byte: number): string {
	const p = join(dir, name);
	writeFileSync(p, Buffer.from([0x89, 0x50, 0x4e, 0x47, byte]));
	return p;
}

describe('QA-07 parity report', () => {
	test('a parity run writes parity-report/index.html with one section per pair', () => {
		const attachments: Att[] = [];
		const out = run([
			fakeTest({ title: 'G-20', screen: 'G-20', outcome: 'expected', results: [{ status: 'passed', attachments }] }),
			fakeTest({ title: 'G-21', screen: 'G-21', outcome: 'unexpected', results: [{ status: 'failed', attachments }] }),
			fakeTest({ title: 'T-02 tv', screen: 'T-02', outcome: 'skipped', skip: 'app route 404s' })
		]);
		const html = readFileSync(join(out, 'index.html'), 'utf8');
		expect(sectionsOf(html)).toEqual([
			['G-21', 'failed'],
			['G-20', 'passed'],
			['T-02', 'skipped']
		]);
		expect(html).toContain('3 pairs');
		expect(html).toContain('<pre class="note">app route 404s</pre>');
	});

	test("a pair's prototype and app tests share one section, as bad as its worst test", () => {
		const passed = [{ status: 'passed', attachments: [] }];
		const out = run([
			fakeTest({ title: 'proto G-20', screen: 'G-20', outcome: 'expected', results: passed }),
			fakeTest({ title: 'app G-20', screen: 'G-20', outcome: 'skipped', skip: 'no app screen yet' }),
			fakeTest({ title: 'proto G-21', screen: 'G-21', outcome: 'expected', results: passed }),
			fakeTest({
				title: 'app G-21',
				screen: 'G-21',
				outcome: 'unexpected',
				results: [{ status: 'failed', attachments: [], errors: [{ message: 'differs' }] }]
			})
		]);
		const html = readFileSync(join(out, 'index.html'), 'utf8');
		expect(sectionsOf(html)).toEqual([
			['G-21', 'failed'],
			['G-20', 'passed']
		]);
		expect(html).toContain('passed</span> proto G-20</li><li><span class="badge skipped">skipped</span> app G-20');
	});

	test('a failing pair shows both screenshots and the diff image', () => {
		const src = tmp();
		const out = run([
			fakeTest({
				title: 'G-20 line',
				screen: 'G-20',
				outcome: 'unexpected',
				results: [
					{
						status: 'failed',
						errors: [{ message: '\u001b[31mExpected\u001b[39m 1.4% <pixels> differ' }],
						attachments: [
							{ name: 'G-20-390-expected.png', contentType: 'image/png', path: png(src, 'e.png', 1) },
							{ name: 'G-20-390-actual.png', contentType: 'image/png', path: png(src, 'a.png', 2) },
							{ name: 'G-20-390-diff.png', contentType: 'image/png', path: png(src, 'd.png', 3) }
						]
					}
				]
			})
		]);
		const html = readFileSync(join(out, 'index.html'), 'utf8');
		const section = html.slice(html.indexOf('<section'), html.indexOf('</section>'));
		for (const [label, file, byte] of [
			['Prototype', '0-proto.png', 1],
			['App', '0-app.png', 2],
			['Diff', '0-diff.png', 3]
		] as const) {
			expect(section).toContain(`<figcaption>${label}</figcaption><a href="img/${file}"><img src="img/${file}"`);
			expect(readFileSync(join(out, 'img', file)).at(-1)).toBe(byte);
		}
		expect(section).toContain('Expected 1.4% &lt;pixels&gt; differ');
	});

	test("the comparator's files win over the spec's own shots, which a passing pair shows instead", () => {
		const src = tmp();
		const shots = [
			{ name: PROTO_SHOT, contentType: 'image/png', body: Buffer.from([9]) },
			{ name: APP_SHOT, contentType: 'image/png', body: Buffer.from([8]) }
		];
		const out = run([
			fakeTest({
				title: 'fail',
				screen: 'G-01',
				outcome: 'unexpected',
				results: [
					{
						status: 'failed',
						attachments: [...shots, { name: 'x-expected.png', contentType: 'image/png', path: png(src, 'e.png', 1) }]
					}
				]
			}),
			fakeTest({
				title: 'pass',
				screen: 'G-02',
				outcome: 'expected',
				results: [{ status: 'passed', attachments: shots }]
			})
		]);
		expect(readFileSync(join(out, 'img', '0-proto.png')).at(-1)).toBe(1);
		expect(readFileSync(join(out, 'img', '0-app.png')).at(-1)).toBe(8);
		expect(readFileSync(join(out, 'img', '1-proto.png')).at(-1)).toBe(9);
		expect(existsSync(join(out, 'img', '1-diff.png'))).toBe(false);
	});

	test('a flaky pair shows the attempt that failed', () => {
		const out = run([
			fakeTest({
				title: 'flaky',
				screen: 'G-03',
				outcome: 'flaky',
				results: [
					{ status: 'failed', attachments: [{ name: 'a-diff.png', contentType: 'image/png', body: Buffer.from([7]) }] },
					{ status: 'passed', attachments: [] }
				]
			})
		]);
		expect(readFileSync(join(out, 'img', '0-diff.png')).at(-1)).toBe(7);
		expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('data-status="flaky"');
	});

	test('the semantic diff lists every path that differs', () => {
		const proto = { regions: { 'moment-head': "You're up" }, chips: ['Theo', 'Jo'], count: 8 };
		const app = { regions: { 'moment-head': "You're up" }, chips: ['Theo'], count: 7 };
		expect(semanticDiff(proto, app)).toEqual([
			{ path: 'chips[1]', proto: '"Jo"', app: undefined },
			{ path: 'count', proto: '8', app: '7' }
		]);
		const out = run([
			fakeTest({
				title: 'T-02',
				screen: 'T-02',
				outcome: 'unexpected',
				results: [
					{
						status: 'failed',
						attachments: [
							{ name: SEMANTIC, contentType: 'application/json', body: Buffer.from(JSON.stringify({ proto, app })) }
						]
					}
				]
			})
		]);
		const html = readFileSync(join(out, 'index.html'), 'utf8');
		expect(html).toContain('<h3>Semantic diff</h3>');
		expect(html).toContain('<tr><td>count</td><td>8</td><td>7</td></tr>');
		expect(html).toContain('<tr><td>chips[1]</td><td>&quot;Jo&quot;</td><td>—</td></tr>');
		expect(
			renderReport([{ heading: 'x', status: 'passed', parts: [], images: {}, semantic: { proto, app: proto } }])
		).toContain('Semantic snapshots match.');
	});

	test('a run without the parity project writes no report', () => {
		const out = run([fakeTest({ title: 'gate', project: 'gate', outcome: 'expected' })]);
		expect(existsSync(out)).toBe(false);
	});
});
