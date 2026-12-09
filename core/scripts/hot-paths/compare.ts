// Medians of several bench.ts runs per side, as a markdown table of SQL statements and CPU ms per op.
// Usage, from core/: bun scripts/hot-paths/compare.ts <a-1.json,a-2.json,...> <b-1.json,b-2.json,...> [labelA] [labelB]
import { readFileSync } from 'node:fs';

type Row = Record<string, number | string>;
const [a, b, labelA = 'main', labelB = 'this PR'] = process.argv.slice(2);
if (!a || !b) throw new Error('usage: compare.ts <a.json,...> <b.json,...> [labelA] [labelB]');
const load = (list: string): Row[][] =>
	list.split(',').map((p) => (JSON.parse(readFileSync(p, 'utf8')) as { rows: Row[] }).rows);
const median = (xs: number[]) => {
	const s = [...xs].sort((x, y) => x - y);
	const m = s.length >> 1;
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const A = load(a);
const B = load(b);
const val = (runs: Row[][], step: string, k: string) =>
	median(runs.map((r) => Number(r.find((x) => x.step === step)?.[k] ?? NaN)));

console.log(`| Step | SQL/op ${labelA} | SQL/op ${labelB} | CPU ms/op ${labelA} | CPU ms/op ${labelB} |`);
console.log('| --- | ---: | ---: | ---: | ---: |');
for (const row of A[0]!) {
	const step = String(row.step);
	const idle = step.startsWith('idle');
	const q = idle ? 'sql' : 'sql/op';
	const c = idle ? 'cpuMs' : 'cpuMs/op';
	const cells = [val(A, step, q), val(B, step, q), val(A, step, c).toFixed(2), val(B, step, c).toFixed(2)];
	console.log(`| ${step} | ${cells.join(' | ')} |`);
}
