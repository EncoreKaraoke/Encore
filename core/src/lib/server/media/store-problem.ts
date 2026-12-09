// The one boot refusal about the media store, in a file that imports nothing: server.ts runs it before core boots, and
// vite.config.ts runs it before `bun run dev` serves, which must not load the database to do so.

/** Boot refuses an object store it cannot use, rather than falling back to the volume while the operator believes
 *  media is in a bucket: `MEDIA_STORE=object` with no `S3_BUCKET`, or only half a key pair. Names the variable, never
 *  a value. */
export function mediaStoreProblem(env: Record<string, string | undefined>): string | null {
	if ((env.MEDIA_STORE ?? 'local').trim().toLowerCase() !== 'object') return null;
	if (!env.S3_BUCKET?.trim())
		return 'MEDIA_STORE=object needs S3_BUCKET, the bucket core and the workers keep media in.';
	const id = !!env.S3_ACCESS_KEY_ID?.trim();
	const secret = !!env.S3_SECRET_ACCESS_KEY?.trim();
	if (id !== secret)
		return (
			`MEDIA_STORE=object has ${id ? 'S3_ACCESS_KEY_ID' : 'S3_SECRET_ACCESS_KEY'} set without ` +
			`${id ? 'S3_SECRET_ACCESS_KEY' : 'S3_ACCESS_KEY_ID'}: set both, or neither to use AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.`
		);
	return null;
}
