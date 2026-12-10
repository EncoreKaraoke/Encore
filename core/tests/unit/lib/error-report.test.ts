import { expect, test } from 'bun:test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { errorLine, reportError } from '$lib/error-report';

test("a failed query is logged without its params: no guest's name or token hash reaches the log (#4631)", () => {
	const driver = new Error('database or disk is full');
	driver.name = 'SQLiteError';
	const failed = new DrizzleQueryError(
		'update "singers" set "display_name" = ?, "session_token" = ? where "id" = ?',
		['Sam', 'hash-of-a-session', 's1'],
		driver
	);
	const line = errorLine(failed);
	expect(line).toContain('Failed query: update "singers"');
	expect(line).toContain('(cause: SQLiteError: database or disk is full)');
	for (const leak of ['params', 'Sam', 'hash-of-a-session', '\n']) expect(line).not.toContain(leak);

	const logged: string[] = [];
	reportError(
		failed,
		{ route: '/api/me', status: 500 },
		(l) => logged.push(l),
		() => 'r1'
	);
	expect(logged).toEqual([`error requestId=r1 route=/api/me status=500 ${line}`]);
});

test('a plain error is its name and first line; anything else is stringified', () => {
	expect(errorLine(new TypeError('bad\n    at x (file.ts:1:1)'))).toBe('TypeError: bad');
	expect(errorLine('SQLITE_BUSY')).toBe('SQLITE_BUSY');
});
