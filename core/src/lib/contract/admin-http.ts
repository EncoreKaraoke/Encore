// The admin HTTP shapes (03 D-46), split by surface. Types only. Each admin API item adds its own here.
import type { PersonRef } from './roles';
import type { Slot } from './state';

/** What a guest says is wrong with a song's lyrics (D-29). */
export type LyricsReportKind = 'timing' | 'words' | 'wrong-song' | 'other';

/** One open report in A-11's inbox (D-29, D-46). */
export interface LyricsReportRow {
	id: string;
	mediaId: string;
	title: string;
	kind: LyricsReportKind;
	line?: string;
	note?: string;
	// shortcut: `slot` arrives with the singer colour-slot mapping (OD-04); until then a row carries the name only.
	by: PersonRef & { name: string; slot?: Slot };
	at: string;
}
