// Re-arch D (#5430): what the nights history and recap read of the app, so their signatures say so and a test
// can hand them just these.
import type { EncoreApp } from '../app';

export type NightsDeps = Pick<EncoreApp, 'activeRoomId' | 'mediaById' | 'nights' | 'now' | 'singers' | 'workerHub'>;
