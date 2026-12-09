// ObjectMediaStore through Bun's real S3Client against a real S3 server, which CI's object-store job starts on
// 127.0.0.1 (#3976). Skipped without S3_TEST_ENDPOINT. The keys there are placeholders, read by Bun from
// S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY: this file never names or logs one.
import { describe, expect, test } from 'bun:test';
import { ObjectMediaStore, bunS3Client } from '$lib/server/media/object-store';

const endpoint = process.env.S3_TEST_ENDPOINT;
const bucket = process.env.S3_TEST_BUCKET ?? 'encore-test';

describe.skipIf(!endpoint)('ObjectMediaStore on a real S3 server', () => {
	// A prefix per run, so a rerun never reads the last one's objects.
	const prefix = `run-${Date.now()}/`;
	const store = new ObjectMediaStore(bunS3Client({ kind: 'object', bucket, endpoint, region: 'us-east-1', prefix }), {
		prefix
	});

	test('put, size, range and get round-trip; an absent key is null in one request, not an error', async () => {
		await store.put('derived/stems/m1-vocals.flac', new TextEncoder().encode('0123456789'));
		expect(await store.exists('derived/stems/m1-vocals.flac')).toBe(true);
		expect(await store.size('derived/stems/m1-vocals.flac')).toBe(10);
		expect(await (await store.getRange('derived/stems/m1-vocals.flac', 2, 4))?.text()).toBe('234');
		const body = await store.get('derived/stems/m1-vocals.flac');
		expect(await new Response(body).text()).toBe('0123456789');
		expect(await store.size('derived/stems/m1-absent.flac')).toBeNull();
		expect(await store.exists('derived/stems/m1-absent.flac')).toBe(false);
		expect(await store.get('derived/stems/m1-absent.flac')).toBeNull();
	});

	test("list names a folder's own files only, and delete removes one (absent is not an error)", async () => {
		await store.put('derived/lyrics/m2-a.json', new Uint8Array(1));
		await store.put('derived/lyrics/m2-b.json', new Uint8Array(1));
		await store.put('derived/lyrics/sub/m2-c.json', new Uint8Array(1));
		expect((await store.list('derived/lyrics')).sort()).toEqual(['m2-a.json', 'm2-b.json']);
		await store.delete('derived/lyrics/m2-a.json');
		await store.delete('derived/lyrics/m2-a.json');
		expect(await store.list('derived/lyrics')).toEqual(['m2-b.json']);
	});
});
