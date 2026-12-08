// A-09 Model profile's pure parts: the usage words, the Rooms ceilings and "no online worker has this model".
import { expect, test } from 'bun:test';
import { CEILINGS, noneHave, usageDiffers, usageParts } from '$lib/admin/profile';
import type { Worker } from '$lib/contract/state';
import { SEP } from '$lib/copy/sep';

test('A-09-AT-01, R5-105: a line says how many workers use it and set their own, only when they differ', () => {
	expect(usageParts({ using: 2, of: 3, changed: 1 }).join('')).toBe(`2 of 3 workers use this${SEP}1 set their own`);
	expect(usageParts({ using: 2, of: 3, changed: 0 })).toEqual(['2 of 3', ' workers use this', '']);
	expect(usageDiffers({ using: 2, of: 3, changed: 0 })).toBe(true);
	expect(usageDiffers({ using: 3, of: 3, changed: 1 })).toBe(true);
	expect(usageDiffers({ using: 3, of: 3, changed: 0 })).toBe(false);
	expect(usageDiffers({ using: 0, of: 0, changed: 0 })).toBe(false);
	expect(usageDiffers(undefined)).toBe(false);
});

test('A-09 §7: the Rooms choices map to maxQualityRank null, 20 and 10', () => {
	expect(CEILINGS.map((c) => c.rank)).toEqual([null, 20, 10]);
});

const info = (id: string, downloaded = true) => ({ id, label: id, downloaded, rank: 0 });
const worker = (status: Worker['status'], stems: ReturnType<typeof info>[]) =>
	({ id: status, status, catalogue: { stems, aligners: [], asr: [] } }) as unknown as Worker;

test('A-09 §5: a default no online worker has is flagged; an unknown catalogue or offline worker flags nothing', () => {
	expect(noneHave([worker('idle', [info('htdemucs')])], 'stems', 'htdemucs_ft')).toBe(true);
	expect(noneHave([worker('idle', [info('htdemucs_ft', false)])], 'stems', 'htdemucs_ft')).toBe(true);
	expect(
		noneHave([worker('idle', [info('htdemucs')]), worker('working', [info('htdemucs_ft')])], 'stems', 'htdemucs_ft')
	).toBe(false);
	expect(noneHave([worker('offline', [info('htdemucs')])], 'stems', 'htdemucs_ft')).toBe(false);
	expect(noneHave([worker('idle', [])], 'stems', 'htdemucs_ft')).toBe(false);
	expect(noneHave([], 'stems', 'htdemucs_ft')).toBe(false);
});
