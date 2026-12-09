// #3799: the T- screens a night shows once or never, in one chunk off /tv's boot path (`screens-load.svelte.ts`). One
// chunk, not eleven: each would be a stylesheet in the page's head and a gzip frame of its own. T-13 and T-14 are a
// second screen's roles, which the room's TV never shows; a TV in one paints it first, so its page load awaits the chunk.
// T-09 and T-10 follow the lobby, which fetches the chunk. The test tone is T-08's alone, so it comes with it.
// T-04, the stage, is lazy too, in a chunk of its own (`lazy-stage.ts`, #4289).
export { default as T03Intro } from './screens/T03Intro.svelte';
export { default as T05Making } from './screens/T05Making.svelte';
export { default as T08Test } from './screens/T08Test.svelte';
export { default as T09Phase } from './screens/T09Phase.svelte';
export { default as T10Featured } from './screens/T10Featured.svelte';
export { default as T11SoFar } from './screens/T11SoFar.svelte';
export { default as T12Finale } from './screens/T12Finale.svelte';
export { default as T13Board } from './screens/T13Board.svelte';
export { default as T14Words } from './screens/T14Words.svelte';
export { default as T15ShutOut } from './screens/T15ShutOut.svelte';
export { default as T16Offline } from './screens/T16Offline.svelte';
export { playTestTone } from './tone';
