// An in-memory S3 for the ObjectMediaStore tests: no network, no keys.
import type { S3Like } from '$lib/server/media/object-store';

/** A bucket in a Map. It lists two keys a page, so a folder of three takes the continuation token, and a key past the
 *  delimiter is a subfolder's, not the folder's. */
export function fakeS3(): S3Like & { store: Map<string, Blob> } {
	const store = new Map<string, Blob>();
	return {
		store,
		file(key: string) {
			return {
				async exists() {
					return store.has(key);
				},
				async write(data: Uint8Array | ReadableStream | Blob) {
					store.set(key, data instanceof Blob ? data : await new Response(data as BodyInit).blob());
				},
				stream() {
					return (store.get(key) ?? new Blob()).stream();
				},
				async stat() {
					const blob = store.get(key);
					// As Bun.S3Client: a HEAD of an absent key throws an S3Error coded NoSuchKey.
					if (!blob) throw Object.assign(new Error(`${key}: not found`), { name: 'S3Error', code: 'NoSuchKey' });
					return { size: blob.size };
				},
				slice(start: number, end: number) {
					// Mirrors Bun.S3File.slice: EXCLUSIVE end, like Blob.slice.
					return (store.get(key) ?? new Blob()).slice(start, end);
				},
				async delete() {
					store.delete(key);
				}
			};
		},
		async list({ prefix, delimiter, continuationToken }) {
			const keys = [...store.keys()]
				.filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes(delimiter))
				.sort();
			const from = continuationToken ? Number(continuationToken) : 0;
			const page = keys.slice(from, from + 2);
			const more = from + 2 < keys.length;
			return {
				contents: page.map((key) => ({ key })),
				isTruncated: more,
				...(more ? { nextContinuationToken: String(from + 2) } : {})
			};
		}
	};
}
