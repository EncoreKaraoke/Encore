// The one boot refusal about the media store, in a file that imports nothing: server.ts runs it before core boots, and
// vite.config.ts runs it before `bun run dev` serves, which must not load the database to do so.

/** Boot refuses `MEDIA_STORE=object`: core would read the bucket, but the worker has no object-store path and
 *  writes to its own volume, so no song would ever play. shortcut: lift this with the worker's half (#3976). */
export function mediaStoreProblem(env: Record<string, string | undefined>): string | null {
	if ((env.MEDIA_STORE ?? 'local').trim().toLowerCase() !== 'object') return null;
	return (
		'MEDIA_STORE=object is not supported yet: the worker cannot write to an object store, so no song would ' +
		'become playable. Unset it (or set MEDIA_STORE=local) and give the worker the same media volume.'
	);
}
