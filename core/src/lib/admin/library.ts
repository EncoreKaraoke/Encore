// A song's state tag, shared by A-11's rows and A-12's head (A-11 §5), and A-12's "made with" line.
import type { LibraryRow, SongAdminState } from '$lib/contract/admin-http';
import { SEPARATOR_ENGINES } from '$lib/contract/lyrics/separators';
import { t } from '$lib/copy/en-admin';

/** The phones' state (AR-12), with a song in the queue split by why it isn't ready. */
export const STATE_TAG: Record<SongAdminState, 'ok' | 'warn' | 'no' | 'info'> = {
	ready: 'ok',
	prep: 'warn',
	cant: 'no',
	making: 'info',
	waiting: 'info',
	held: 'no'
};

const stemsLabel = (id: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === id)?.label ?? id;

/** Empty for a song made when picked or that couldn't be made: its state tag already says so. */
export function madeWithLine({ state, madeWith: m }: Pick<LibraryRow, 'state' | 'madeWith'>): string {
	const w = t.admin.songFix.madeWith;
	if (m?.stemsModel && m.stemsWorker)
		return w.done(stemsLabel(m.stemsModel), m.stemsWorker) + (m.alignWorker ? w.align(m.alignWorker) : '');
	return state === 'prep' || state === 'cant' ? '' : w.unknown;
}
