// 00-shell §5.2, ADM-SH-05/06 and §5.4: pulse(), the nav badges, the tab dots and the queue line over the fixture states.
import { expect, test } from 'bun:test';
import { adminFixture, type AdminState } from '$lib/admin/fixtures';
import { badgesOf, dotsOf, missingModel, pulse, queueLine } from '$lib/admin/pulse';
import { SEP } from '$lib/copy/sep';

const NOW = Date.parse('2026-12-04T20:00:00Z');
const box = (...states: AdminState[]) => adminFixture(states, NOW);

test('the default box: one song being made, one worker offline, so warn', () => {
	const p = pulse(box());
	expect(p).toMatchObject({ level: 'warn', up: 2, all: 3, offline: 1, running: 1, waiting: 0 });
	expect(p.line1).toBe(`1 song being made${SEP}1 worker offline`);
	expect(p.line2).toBe(`0 waiting${SEP}4 failed today${SEP}2 of 3 workers up`);
	expect(p.short).toBe('1 to check');
	expect(p.label).toBe(
		`The box right now: 1 to check. 1 song being made${SEP}1 worker offline. 0 waiting${SEP}4 failed today${SEP}2 of 3 workers up. Open details`
	);
});

test('#5154: the name holds, unbroken, the short line the Status tab and 130 % show, and the 390 pill’s two lines', () => {
	for (const states of [[], ['offline'], ['storagelow'], ['first'], ['first', 'storagelow']] as AdminState[][]) {
		const p = pulse(box(...states));
		expect(p.label).toContain(p.short);
		// axe's label-content-name-mismatch wants the shown words as one run: line 1 straight before line 2.
		expect(p.label).toContain(`${p.line1}. ${p.line2}`);
		expect(p.label.split(`${p.short}.`).length).toBe(2);
	}
});

test('?state=first: no worker connected, red; nothing is "blocked" with no worker (admin.js:145)', () => {
	const b = box('first');
	const p = pulse(b);
	expect(p.level).toBe('no');
	expect(p.line1).toBe('No worker connected');
	expect(p.short).toBe('No worker connected');
	// No "0 of 0 workers up": the first line already says there is none.
	expect(p.line2).toBe(`${p.waiting} waiting${SEP}${p.failed} failed today`);
	// With another warning too, the pill still counts it.
	const more = pulse(box('first', 'storagelow'));
	expect(more.short).toBe(`No worker connected${SEP}1 more to check`);
	expect(more.label).toStartWith(`The box right now: No worker connected${SEP}1 more to check. `);
	expect(badgesOf(b).workers).toBeUndefined();
	expect(dotsOf(b).box).toBeUndefined();
});

test('?state=storagelow is red, and the line ends "storage low"', () => {
	const p = pulse(box('storagelow'));
	expect(p.level).toBe('no');
	expect(p.line1).toBe(`1 song being made${SEP}1 worker offline${SEP}storage low`);
});

test('?state=offline: Stage GPU drops too, so nothing is being made and one waits', () => {
	const p = pulse(box('offline'));
	expect(p).toMatchObject({ level: 'warn', offline: 2, running: 0, waiting: 1 });
	expect(p.line1).toBe(`Nothing being made${SEP}2 workers offline`);
	// §9 AT5: with every worker offline nothing is "blocked", but the short pill still says songs can't be made.
	const none = box('offline');
	none.workers = none.workers.map((w) => ({ ...w, status: 'offline' as const }));
	expect(pulse(none).short).toMatch(/^Can't make songs/);
});

test('?state=missing counts a model missing; plain http alone is warn', () => {
	expect(pulse(box('missing')).line1).toBe(`1 song being made${SEP}1 worker offline${SEP}1 model missing`);
	const fine = box();
	fine.workers = fine.workers.filter((w) => w.status !== 'offline');
	fine.needsYou = [];
	fine.failedToday = { attempts: 0, newest: [] };
	expect(pulse(fine)).toMatchObject({ level: 'ok', short: '1 song being made' });
	expect(pulse({ ...fine, box: { ...fine.box, https: false } }).level).toBe('warn');
	fine.queue = { running: [], waiting: [] };
	expect(pulse(fine).short).toBe('All good');
});

test('the nav badges and tab dots follow the same facts', () => {
	expect(badgesOf(box())).toEqual({
		workers: { level: 'warn', text: '1 to check' },
		library: { level: 'warn', text: '3 reports' }
	});
	expect(dotsOf(box())).toEqual({ box: ', 1 to check', songs: ', lyrics reports' });
	const bad = box('storagelow', 'plainhttp');
	bad.blocked = ['stems'];
	bad.openReports = 2;
	bad.tvExtras = {
		defs: [],
		state: [{ key: 'glow-flicker', enabled: true, status: 'auto-off' }],
		screens: [],
		connected: 1
	};
	expect(badgesOf(bad)).toEqual({
		workers: { level: 'no', text: "Can't make songs" },
		library: { level: 'warn', text: '2 reports' },
		storage: { level: 'no', text: 'Low' },
		network: { level: 'warn', text: 'http' },
		tvExtras: { level: 'warn', text: 'Turned off' }
	});
	expect(dotsOf(bad)).toEqual({ box: ", new songs can't be made", songs: ', lyrics reports', more: ', needs you' });
});

test('§5.4 the queue line: running, finishing, on hold, waiting', () => {
	const b = box();
	const job = b.queue.running[0]!;
	expect(queueLine(job, b.workers, [])).toEqual({
		sub: `Stage GPU${SEP}20%`,
		chip: { kind: 'info', text: 'Running' },
		running: true
	});
	const off = b.workers.map((w) => (w.id === 'stage-gpu' ? { ...w, does: { ...w.does, stems: false } } : w));
	expect(queueLine(job, off, []).chip.text).toBe('Finishing');
	const waiting = { ...job, status: 'queued' as const, workerId: null, pct: null, whyText: 'Waiting for Stage GPU' };
	expect(queueLine(waiting, b.workers, ['stems'])).toMatchObject({
		// #4867: beside the "On hold" chip, the line doesn't say it again.
		sub: 'No worker splits the voice',
		chip: { kind: 'no', text: 'On hold' }
	});
	expect(queueLine(waiting, b.workers, [])).toMatchObject({ sub: 'Waiting for Stage GPU', chip: { kind: 'off' } });
});

test('#5202: a running stage with no progress says when it started, given the clock; with a percent, the percent', () => {
	const b = box();
	const job = { ...b.queue.running[0]!, pct: 0 };
	const now = Date.parse(job.since) + 3 * 60_000;
	expect(queueLine(job, b.workers, [], now).sub).toBe(`Stage GPU${SEP}started 3 min ago`);
	// A-23 says its own "started" line, so passes no clock.
	expect(queueLine(job, b.workers, []).sub).toBe('Stage GPU');
	expect(queueLine({ ...job, pct: 40 }, b.workers, [], now).sub).toBe(`Stage GPU${SEP}40%`);
});

test("#4868: a problem with words of its own isn't Model missing", () => {
	expect(missingModel({ status: 'problem' })).toBe(true);
	expect(missingModel({ status: 'problem', problem: 'out of disk' })).toBe(false);
	expect(missingModel({ status: 'idle' })).toBe(false);
});
