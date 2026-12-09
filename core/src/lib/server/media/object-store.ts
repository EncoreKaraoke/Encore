// S3/MinIO-backed MediaStore for scale-out. The client is injected behind a tiny interface, so the whole
// store unit-tests with no network or creds.
//
// BYTES TRANSIT THE CORE, BY DESIGN: `size`/`getRange` answer with ranged GETs through the same-origin
// `/media/<ref>` route. There is no presigned direct-to-S3 URL and that member must not be re-added.

import { safeRefSyntax } from './local-files';
import { objectKey, type MediaStore, type ObjectStoreConfig } from './store';

/** Bun.S3Client satisfies it; tests pass a fake. */
export interface S3Like {
	/** Object handle exposing exists/write/stream/size/slice for a single key. */
	file(key: string): {
		exists(): Promise<boolean>;
		write(data: Uint8Array | ReadableStream | Blob): Promise<unknown>;
		stream(): ReadableStream;
		/** HEAD for metadata: `.size` is the byte length, no body. An absent key throws, `code: 'NoSuchKey'`. */
		stat(): Promise<{ size: number }>;
		/** A ranged GET, EXCLUSIVE-end like `Blob.slice`, without downloading the whole object. A Blob, so
		 *  the response carries `Content-Length`. */
		slice(start: number, end: number): Blob;
		/** Absent is not an error. */
		delete(): Promise<void>;
	};
	/** One page of keys under `prefix`; with `delimiter: '/'`, only the folder's own files are in `contents`. */
	list(opts: { prefix: string; delimiter: string; continuationToken?: string }): Promise<{
		contents?: { key: string }[];
		isTruncated?: boolean;
		nextContinuationToken?: string;
	}>;
}

/** A ref names one object under the prefix, or nothing. The syntax is the local store's (`safeRefSyntax`: no NUL,
 *  no leading `/`, no dot segment, decoded first), and a key has no use for a `\` or an empty segment either. This
 *  guards syntax only: what a public ref may name (not `meta/`) is the `/media` route's `safeMediaPath`, which runs
 *  before any store. */
const safeRef = (ref: string) => safeRefSyntax(ref) !== null && !ref.includes('\\') && ref.split('/').every(Boolean);

export class ObjectMediaStore implements MediaStore {
	readonly kind = 'object' as const;
	#client: S3Like;
	#prefix: string | undefined;

	constructor(client: S3Like, config: Pick<ObjectStoreConfig, 'prefix'>) {
		this.#client = client;
		this.#prefix = config.prefix;
	}

	#file(ref: string) {
		return safeRef(ref) ? this.#client.file(objectKey(this.#prefix, ref)) : null;
	}

	#must(ref: string) {
		const f = this.#file(ref);
		if (!f) throw new Error(`unsafe media ref: ${ref}`);
		return f;
	}

	async exists(ref: string): Promise<boolean> {
		return (await this.#file(ref)?.exists()) ?? false;
	}

	async get(ref: string): Promise<ReadableStream | null> {
		const f = this.#file(ref);
		return f && (await f.exists()) ? f.stream() : null;
	}

	/** Half the range capability `/media` needs: without it the route degrades to a range-less `200` and
	 *  WebKit never plays. */
	async size(ref: string): Promise<number | null> {
		const f = this.#file(ref);
		if (!f) return null;
		// One HEAD: an absent key throws `NoSuchKey` (Bun's S3Error, checked against a real server in CI).
		try {
			return (await f.stat()).size;
		} catch (err) {
			if ((err as { code?: unknown })?.code === 'NoSuchKey') return null;
			throw err;
		}
	}

	/** INCLUSIVE, via a ranged GET. `slice`'s end is EXCLUSIVE, hence `end + 1`: wrong here drops the final
	 *  byte and reads as a corrupt stream. A Blob, so the response carries `Content-Length`. */
	async getRange(ref: string, start: number, end: number): Promise<Blob | null> {
		const f = this.#file(ref);
		if (!f || !(await f.exists())) return null;
		return f.slice(start, end + 1);
	}

	async put(ref: string, data: Uint8Array | ReadableStream | Blob): Promise<void> {
		await this.#must(ref).write(data);
	}

	async delete(ref: string): Promise<void> {
		await this.#must(ref).delete();
	}

	async list(dir: string): Promise<string[]> {
		if (!safeRef(dir)) return [];
		const prefix = objectKey(this.#prefix, `${dir}/`);
		const names: string[] = [];
		let continuationToken: string | undefined;
		do {
			const page = await this.#client.list({ prefix, delimiter: '/', continuationToken });
			for (const { key } of page.contents ?? []) if (key.length > prefix.length) names.push(key.slice(prefix.length));
			continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
		} while (continuationToken);
		return names;
	}
}

/** Imported lazily by app.ts only when MEDIA_STORE=object, so the local default never touches S3. */
export function bunS3Client(config: ObjectStoreConfig): S3Like {
	// Global in the Bun runtime; typed loosely to avoid a hard bun-types coupling.
	const S3 = (globalThis as { Bun?: { S3Client?: new (o: unknown) => S3Like } }).Bun?.S3Client;
	if (!S3) throw new Error('Bun.S3Client unavailable — object MediaStore requires the Bun runtime');
	return new S3({
		bucket: config.bucket,
		endpoint: config.endpoint,
		region: config.region
	});
}
