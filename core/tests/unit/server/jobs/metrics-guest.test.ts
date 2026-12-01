// #1586: what a guest's /api/metrics reading withholds, field by field.
import { expect, test } from 'bun:test';
import { forGuest } from '$lib/server/jobs/metrics';

const reading = () => ({
	sample: { attempts: 3 },
	failures: [{ cause: 'other', songs: 1, lastError: 'ENOENT /home/someone/encore/data/x.wav' as string | null }],
	devices: [
		{ workerId: 'studio-mac', device: 'mps' },
		{ workerId: null, device: 'cpu' }
	],
	workers: [
		{ workerId: 'studio-mac', slotsFree: 1, host: { deviceName: 'Apple M2' }, profile: { device: 'mps' } },
		{ workerId: 'garage-pc', slotsFree: 0, host: { platform: 'linux' }, profile: null }
	] as { workerId: string; slotsFree: number; host: object | null; profile: object | null }[],
	slowestProcesses: [{ processingId: 'p-9', mediaId: 'm-1', title: 'Sweet Caroline', totalMs: 9 }]
});

test('a guest gets no error text, no machine facts, aliased workers and no song or job ids', () => {
	const g = forGuest(reading());
	expect(g.failures).toEqual([{ cause: 'other', songs: 1, lastError: null }]);
	expect(g.workers).toEqual([
		{ workerId: 'Machine 1', slotsFree: 1, host: null, profile: null },
		{ workerId: 'Machine 2', slotsFree: 0, host: null, profile: null }
	]);
	// The same machine keeps one name across the two lists; an unknown one stays unknown.
	expect(g.devices.map((d) => d.workerId)).toEqual(['Machine 1', null]);
	expect(g.slowestProcesses).toEqual([{ processingId: '0', mediaId: '', title: 'Sweet Caroline', totalMs: 9 }]);
	expect(JSON.stringify(g)).not.toMatch(/studio-mac|garage-pc|\/home\/|Apple M2|m-1|p-9/);
	expect(g.sample).toEqual({ attempts: 3 });
});
