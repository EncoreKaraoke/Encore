// A-08's pure parts: R4B-02's "last online worker for a job" test, which decides the confirm before turning it off.
import { expect, test } from 'bun:test';
import type { Worker } from '$lib/contract/state';
import { adminFixture } from '$lib/admin/fixtures';
import { lastOnlineFor } from '$lib/admin/worker';

const NOW = Date.parse('2026-12-02T22:05:00.000Z');

test('A-08-AT-04: with Stage GPU online, Kitchen laptop is not the last for stems', () => {
	const { workers } = adminFixture([], NOW);
	expect(lastOnlineFor(workers, 'kitchen-laptop', 'stems')).toBe(false);
});

test('A-08-AT-03: with Stage GPU offline, Kitchen laptop is the last online worker for stems', () => {
	const { workers } = adminFixture(['offline'], NOW);
	expect(lastOnlineFor(workers, 'kitchen-laptop', 'stems')).toBe(true);
	// An offline worker turning a job off never blocks anything, and nor does one that doesn't do it.
	expect(lastOnlineFor(workers, 'old-mini', 'align')).toBe(false);
	const off: Worker[] = workers.map((w) =>
		w.id === 'kitchen-laptop' ? { ...w, does: { ...w.does, stems: false } } : w
	);
	expect(lastOnlineFor(off, 'kitchen-laptop', 'stems')).toBe(false);
});

test("a worker with a problem (its model missing) doesn't take the job, as the prototype's takes() reads it", () => {
	const { workers } = adminFixture([], NOW);
	const stuck: Worker[] = workers.map((w) => (w.id === 'kitchen-laptop' ? w : { ...w, status: 'problem' }));
	expect(lastOnlineFor(stuck, 'kitchen-laptop', 'stems')).toBe(true);
});

test('an unknown worker is never the last', () => {
	expect(lastOnlineFor(adminFixture([], NOW).workers, 'nope', 'fetch')).toBe(false);
});
