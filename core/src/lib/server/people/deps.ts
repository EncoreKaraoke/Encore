// Re-arch D (#5430): what the people module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type PeopleDeps = Pick<EncoreApp, 'now' | 'people'>;
