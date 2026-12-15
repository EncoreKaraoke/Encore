// Settings as public-origin.ts reads them: only the saved join address. `saved('')` is a room with none saved.
import type { JoinSettings } from '$lib/server/public-origin';

export const saved = (joinOrigin: string) => ({ getGlobal: () => ({ joinOrigin }) }) as unknown as JoinSettings;
