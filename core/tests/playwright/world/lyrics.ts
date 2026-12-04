// D-46's lyrics save for probes that replace a song's whole text: every line by index, and the rest of the shown
// lines emptied, as the old song page's shim does (src/lib/stores/room.ts).
import type { APIRequestContext, APIResponse } from '@playwright/test';

type Req = Pick<APIRequestContext, 'get' | 'put'>;

export async function saveWords(
	req: Req,
	mediaId: string,
	lines: { text: string }[],
	rev?: number
): Promise<APIResponse> {
	const at = `/api/admin/library/${encodeURIComponent(mediaId)}`;
	const detail = await req.get(`${at}?lines=all`);
	const shown = detail.ok()
		? ((await detail.json()) as { data: { lyrics: { lineCount: number } } }).data.lyrics.lineCount
		: 0;
	const edits = lines.map((l, index) => ({ index, text: l.text }));
	for (let index = lines.length; index < shown; index++) edits.push({ index, text: '' });
	return req.put(`${at}/lyrics`, { data: { lines: edits, ...(rev === undefined ? {} : { rev }) } });
}
