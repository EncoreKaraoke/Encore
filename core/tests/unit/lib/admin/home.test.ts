// A-06 §5: each Needs you row's words, order and fixes, At a glance's chips and First run's steps, over the fixture
// moments and states the page and its parity pairs use.
import { expect, test } from 'bun:test';
import { ADMIN_STATES, adminFixture, type AdminState } from '$lib/admin/fixtures';
import { firstRun, glance, hiddenFor, hiddenTag, needsRows } from '$lib/admin/home';
import { pulse } from '$lib/admin/pulse';
import type { NeedsYouItem } from '$lib/contract/state';
import { t as tp } from '$lib/copy';
import { t } from '$lib/copy/en-admin';

const NOW = Date.parse('2026-12-04T22:05:00Z');
const h = t.admin.home;
const box = (states: AdminState[] = [], at?: string) => adminFixture(states, NOW, at);
const rowsOf = (b: ReturnType<typeof box>) =>
	needsRows({ needsYou: b.needsYou, workers: b.workers, storage: b.storage, openReports: b.openReports, now: NOW });

test('A-06-AT-01: the default box: Old mini is offline, with its last-seen time and its own page', () => {
	const rows = rowsOf(box());
	expect(rows.map((r) => r.title)).toEqual(['Old mini is offline', '3 lyrics problems reported']);
	expect(rows[0]).toMatchObject({
		level: 'warn',
		line: 'Last seen 2 h 6 min ago. Its settings are kept for when it comes back.',
		fixes: [{ kind: 'link', label: 'Open Old mini', href: '/admin/workers/old-mini' }]
	});
	expect(rows[0]!.checkId).toBeUndefined();
});

test('A-06-AT-01: Kai’s Livin’ on a Prayer is being made at 20 % on Stage GPU; Alex is host from the duet', () => {
	const b = box();
	expect(b.queue.running).toMatchObject([
		{ title: "Livin' on a Prayer", forName: 'Kai', pct: 20, workerId: 'stage-gpu' }
	]);
	expect(b.room?.host).toBeNull();
	expect(box([], 'duet').queue.running[0]?.pct).toBe(90);
	expect(box([], 'duet').room).toMatchObject({ hostName: 'Alex', host: { by: { singerId: 'alex' } } });
});

test('A-06-AT-02: ?at=late: the failed-song row says fail.admin for Kai, then what happens next, and links its log', () => {
	const b = box([], 'late');
	expect(b.queue.running).toEqual([]);
	const row = rowsOf(b).find((r) => r.level === 'info')!;
	expect(row.title).toBe("Livin' on a Prayer couldn't be made");
	expect(row.line).toBe(
		tp.fail.admin("Livin' on a Prayer", 'split the voice', 'Stage GPU', 'out of memory', 'Kai') +
			' Nothing else happens to it until you re-make it.'
	);
	expect(row.fixes).toEqual([{ kind: 'link', label: 'Open its log', href: '/admin/metrics/livin-prayer' }]);
});

test('a failed song nobody was waiting for says so', () => {
	const item: NeedsYouItem = {
		id: 'failed-song-x',
		level: 'info',
		kind: 'failed-song',
		params: { song: 'Bohemian Rhapsody', mediaId: 'x', job: 'stems', worker: 'Stage GPU', reason: 'hung' },
		at: new Date(NOW).toISOString()
	};
	const [row] = needsRows({ needsYou: [item], workers: [], storage: null, openReports: 0, now: NOW });
	expect(row!.line).toBe(
		"Bohemian Rhapsody failed at split the voice on Stage GPU (stopped as hung). Nobody was waiting for it; phones show it as Can't make tonight. Nothing else happens to it until you re-make it."
	);
});

test('A-06-AT-05: ?state=asked: "Sam asked about Making new songs", with Open Workers and Mark as seen; seen, it leaves', () => {
	const b = box(['asked']);
	const ask = rowsOf(b).find((r) => r.id === 'ask-make')!;
	expect(ask.title).toBe('Sam asked about Making new songs');
	expect(ask.line).toBe(
		'2 min ago, from Room settings › Ready for tonight. Their phone shows "Not ready · Asked" until it\'s fixed.'
	);
	expect(ask.fixes.map((f) => f.kind)).toEqual(['link', 'seen']);
	const seen = b.needsYou.map((i) => (i.id === 'ask-make' ? { ...i, seen: true } : i));
	expect(rowsOf({ ...b, needsYou: seen }).map((r) => r.id)).not.toContain('ask-make');
});

test('§5 order: no maker first, each worker in list order, storage, http, TV extras, failed songs, asks, reports', () => {
	const at = new Date(NOW).toISOString();
	const item = (kind: NeedsYouItem['kind'], params: NeedsYouItem['params'] = {}): NeedsYouItem => ({
		id: kind,
		level: 'warn',
		kind,
		params,
		at
	});
	const scrambled = [
		{ ...item('ask', { name: 'Sam' }), checkId: 'make' as const },
		item('tv-extra-off', { extra: 'admin.tvExtras.key.glowFlicker.label', screen: 'Living room TV', time: '22:01' }),
		item('plain-http'),
		item('failed-song', { song: 'S', mediaId: 's', job: 'fetch', worker: 'W', reason: 'removed' }),
		item('storage-low'),
		item('model-missing', { name: 'Kitchen laptop', model: 'bs-roformer-1297' }),
		item('worker-offline', { name: 'Old mini' }),
		item('blocked', { jobs: 'stems, align' })
	];
	// Kitchen laptop is listed before Old mini, so its problem comes first, as admin.js `checks` walks the workers.
	const rows = needsRows({ needsYou: scrambled, workers: box().workers, storage: null, openReports: 2, now: NOW });
	expect(rows.map((r) => r.title)).toEqual([
		'No worker splits the voice',
		'No worker times the lyrics',
		"Kitchen laptop can't run its stem model",
		'Old mini is offline',
		'Storage is nearly full',
		'Phones join over plain http',
		'TV turned off Glow flicker to stay smooth',
		"S couldn't be made",
		'Sam asked about Making new songs',
		'2 lyrics problems reported'
	]);
	expect(rows.find((r) => r.title.startsWith('Kitchen'))!.line).toBe(
		'BS-RoFormer is not on this worker, so it takes no stem jobs until you pick one it has.'
	);
	expect(rows.find((r) => r.title.startsWith('TV'))!.line).toBe(
		'Living room TV · 22:01. Turn it back on to try again.'
	);
	// Only the room-level box warnings can be hidden on phones.
	expect(rows.filter((r) => r.checkId).map((r) => r.checkId)).toEqual(['make', 'make', 'space', 'join']);
});

test('TV extra off: the row names the extra, never its copy key (A-25 §8)', () => {
	const off = (extra: string): NeedsYouItem => ({
		id: 'tv-extra-off-x',
		level: 'warn',
		kind: 'tv-extra-off',
		params: { extra, screen: 'Living room TV', time: '22:01' },
		at: new Date(NOW).toISOString()
	});
	const title = (extra: string) =>
		needsRows({ needsYou: [off(extra)], workers: [], storage: null, openReports: 0, now: NOW })[0]!.title;
	expect(title('admin.tvExtras.key.beatVisualizer.label')).toBe('TV turned off Beat visualizer to stay smooth');
	// An extra this build has no name for (the unlisted music-video background) still never shows the key.
	expect(title('admin.tvExtras.key.musicVideoBg.label')).toBe('TV turned off an effect to stay smooth');
	expect(title('glow-flicker')).not.toContain('glow-flicker');
});

test('no worker: the box.maker sentences, and its fix is How to start a worker', () => {
	const [row] = rowsOf(box(['first']));
	expect(row).toMatchObject({ level: 'no', title: 'No worker connected', checkId: 'make' });
	expect(row!.line).toBe(`${tp.box.maker.admin} Ready songs still play. Guests see "${tp.box.maker.phone}"`);
	expect(row!.fixes[0]).toMatchObject({ label: 'How to start a worker', href: '/admin/workers' });
});

test('storage low: the free GB and where saving stops', () => {
	const row = rowsOf(box(['storagelow'])).find((r) => r.checkId === 'space')!;
	expect(row.line).toBe('Only 1.9 GB left under the cap. New songs stop being saved at 1 GB. Ready songs still play.');
});

test('A-06-AT-03/04: the hidden tag names who hid it and as what: the admin before a host, the host after', () => {
	const admin = hiddenFor(box(['hidden']).hidden, 'space')!;
	expect(hiddenTag(admin)).toBe('Hidden on phones by Ruth (admin)');
	expect(hiddenTag(hiddenFor(box(['hidden'], 'duet').hidden, 'space')!)).toBe('Hidden on phones by Alex (host)');
	expect(hiddenFor(box(['hidden']).hidden, 'join')).toBeUndefined();
	expect(hiddenFor(box(['hidden']).hidden, undefined)).toBeUndefined();
});

test('At a glance: Workers, Being made and Failed today chips', () => {
	expect(glance(pulse(box()), [])).toEqual({
		workers: { level: 'warn', text: '2 of 3 online' },
		making: { level: 'info', text: '1 running · 0 waiting' },
		failed: { level: 'warn', text: '4 attempts' }
	});
	expect(glance(pulse(box(['missing'])), []).workers.text).toBe('2 of 3 online · 1 model missing');
	// The prototype's attempts are the same on a first run (admin.js `fails`); none failed reads as ok.
	expect(glance(pulse(box(['first'])), []).failed).toEqual({ level: 'warn', text: '4 attempts' });
	const none = { ...box(['first']), failedToday: { attempts: 0, newest: [] } };
	expect(glance(pulse(none), []).failed).toEqual({ level: 'ok', text: 'Nothing failed' });
	// Songs can't be made and some wait: the chips say so in red.
	const off = box(['offline']);
	expect(glance(pulse({ ...off, blocked: ['stems'] }), ['stems'])).toMatchObject({
		workers: { level: 'no', text: "1 of 3 online · can't make songs" },
		making: { level: 'no', text: '0 running · 1 on hold' }
	});
});

test('A-06-AT-07: First run: nothing done until a worker connects; a passed test is step 3', () => {
	expect(firstRun([])).toEqual({ connected: false, tested: false, done: 0 });
	expect(h.first.tag(firstRun([]).done)).toBe('0 of 3 done · 1 optional');
	const ws = box().workers.map((w) =>
		w.id === 'stage-gpu' ? { ...w, lastTest: { at: '', ok: true, testId: 't' } } : w
	);
	expect(firstRun(ws)).toEqual({ connected: true, tested: true, done: 2 });
});

test('the pill counts to check what Needs you draws as Check or Not ready, in every fixture state', () => {
	for (const s of ADMIN_STATES) {
		const b = box([s]);
		const n = rowsOf(b).filter((r) => r.level === 'warn' || r.level === 'no').length;
		if (n && !b.blocked.length) expect(pulse(b).short, s).toBe(t.admin.pulse.toCheck(n));
	}
});
