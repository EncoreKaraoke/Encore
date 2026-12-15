// Re-arch D (#5430): what the people module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type PeopleDeps = Pick<EncoreApp, 'now' | 'people'>;

/** Ending a person's sessions on other phones: the row, its presence and its open sockets. */
export type SessionsDeps = Pick<EncoreApp, 'now' | 'outbox' | 'presence' | 'singers'>;

/** Keep me and Delete me: every table a kept person's rows live in. */
export type KeptDeps = PeopleDeps &
	SessionsDeps &
	Pick<EncoreApp, 'db' | 'lyricsReports' | 'nights' | 'playlists' | 'searchLog' | 'state'>;
