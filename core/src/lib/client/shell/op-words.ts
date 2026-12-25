// The ops queue's sentences (party/ops.ts's OpWords): the view layer takes its words from the screen (#5852).
import type { OpWords } from '$lib/party/ops';
import { t } from '$lib/copy';
import { here } from '$lib/client/wide/here';

export const opWords: OpWords = {
	// AT-W-29: read when said, so the canvas says "this device".
	get offlineMine() {
		return here(t.line.offlineMine);
	},
	couldntSave: t.state.couldntSaveShort,
	overLimit: t.errors.overLimit,
	tooManyTaps: t.errors.tooManyTaps,
	songChanged: t.toast.why.songChanged,
	locked: (host) => t.host.locked.body(host),
	host: t.singer.host,
	refusal: (code) => {
		const words = (t.errors as Record<string, unknown>)[code];
		return typeof words === 'string' ? words : undefined;
	}
};
