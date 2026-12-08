// #3939 (from #3909): the server's HubDeps come from `buildHubDeps` or `serverHub`, never a literal built by
// hand. Leave once passed `emitNowPlaying` a 6-key bag, so the duet sweep it runs first had no clock, no
// away list and no notice path, and an invite expiring on Leave never told the inviter.
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const SRC = join(import.meta.dir, '..', '..', '..', '..', 'src');
/** The two functions that ARE the assembly. */
const ASSEMBLERS = new Set(['buildHubDeps', 'serverHub']);

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory()
			? sources(join(dir, e.name))
			: e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')
				? [join(dir, e.name)]
				: []
	);
}

const isHubDeps = (t: ts.TypeNode | undefined): boolean =>
	!!t && ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName) && t.typeName.text === 'HubDeps';

/** A literal that spreads another deps object derives from a whole one (`{ ...deps, actorSingerId }`). */
const handBuilt = (n: ts.Node | undefined): n is ts.ObjectLiteralExpression =>
	!!n && ts.isObjectLiteralExpression(n) && !n.properties.some(ts.isSpreadAssignment);

function enclosingFunctionName(n: ts.Node): string | undefined {
	for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
		if (ts.isFunctionDeclaration(p) && p.name) return p.name.text;
		if (
			(ts.isArrowFunction(p) || ts.isFunctionExpression(p)) &&
			ts.isVariableDeclaration(p.parent) &&
			ts.isIdentifier(p.parent.name)
		)
			return p.parent.name.text;
	}
	return undefined;
}

/** Every hand-built HubDeps literal in `files`, as `path:line`. */
export function handBuiltHubDeps(files: { path: string; text: string }[]): string[] {
	const parsed = files.map((f) => ({
		path: f.path,
		sf: ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true)
	}));
	// Which parameter of which function is a HubDeps, by name across the tree.
	const takes = new Map<string, number[]>();
	const note = (name: string, params: ts.NodeArray<ts.ParameterDeclaration>) => {
		const at = params.flatMap((p, i) => (isHubDeps(p.type) ? [i] : []));
		if (at.length) takes.set(name, [...(takes.get(name) ?? []), ...at]);
	};
	for (const { sf } of parsed)
		sf.forEachChild(function visit(n): void {
			if (ts.isFunctionDeclaration(n) && n.name) note(n.name.text, n.parameters);
			if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isArrowFunction(n.initializer))
				note(n.name.text, n.initializer.parameters);
			n.forEachChild(visit);
		});

	const found: string[] = [];
	for (const { path, sf } of parsed)
		sf.forEachChild(function visit(n): void {
			let literal: ts.Node | undefined;
			if (ts.isCallExpression(n)) {
				const callee = ts.isIdentifier(n.expression)
					? n.expression.text
					: ts.isPropertyAccessExpression(n.expression)
						? n.expression.name.text
						: '';
				literal = (takes.get(callee) ?? []).map((i) => n.arguments[i]).find(handBuilt);
			} else if (ts.isVariableDeclaration(n) && isHubDeps(n.type) && handBuilt(n.initializer)) literal = n.initializer;
			else if ((ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) && isHubDeps(n.type) && handBuilt(n.expression))
				literal = n.expression;
			if (literal && !ASSEMBLERS.has(enclosingFunctionName(literal) ?? ''))
				found.push(`${path}:${sf.getLineAndCharacterOfPosition(literal.getStart()).line + 1}`);
			n.forEachChild(visit);
		});
	return found;
}

test('no server code builds a HubDeps by hand; it asks buildHubDeps or serverHub', () => {
	const files = sources(SRC).map((p) => ({ path: relative(SRC, p), text: readFileSync(p, 'utf8') }));
	expect(files.length).toBeGreaterThan(100);
	expect(handBuiltHubDeps(files)).toEqual([]);
});

test('the guard catches the shape #3909 was, and the other ways to spell it', () => {
	const player = 'export function emitNowPlaying(deps: HubDeps): void {}';
	const bad = [
		// The leave.ts bag.
		'export function leave(app) { emitNowPlaying({ state: app.state, broadcast: () => {} }); }',
		'const deps: HubDeps = { state };',
		'const deps = { state } as HubDeps;',
		'const deps = { state } satisfies HubDeps;'
	];
	for (const text of bad)
		expect(
			handBuiltHubDeps([
				{ path: 'p.ts', text: player },
				{ path: 'x.ts', text }
			]),
			text
		).toHaveLength(1);
	const fine = [
		'export function leave(app) { emitNowPlaying(serverHub(app)); }',
		'function f(deps: HubDeps) { emitNowPlaying({ ...deps, actorSingerId: "s" }); }',
		'export function buildHubDeps(app, perFrame): HubDeps { const d: HubDeps = { state }; return d; }'
	];
	for (const text of fine)
		expect(
			handBuiltHubDeps([
				{ path: 'p.ts', text: player },
				{ path: 'x.ts', text }
			]),
			text
		).toEqual([]);
});
