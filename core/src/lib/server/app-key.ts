// The app singleton's global slot, with no import of app.ts (#3906). Only app.ts reads it: everything else is handed
// the app, or the part it needs (#5430).
import type { EncoreApp } from './app';

// SvelteKit's prod bundle is a SEPARATE module graph from server.ts's, so a module-level `let _app` gives each its own
// instance (split-brain state). globalThis is what guarantees ONE across both.
export const APP_KEY = Symbol.for('encore.app');
export type GlobalWithApp = typeof globalThis & { [APP_KEY]?: EncoreApp };
