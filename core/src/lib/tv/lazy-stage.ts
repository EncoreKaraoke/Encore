// #4289: T-04, the stage, in a chunk of its own off /tv's boot path (`screens-load.svelte.ts`): a third of /tv's page
// chunk, with the player only it and T-03 make. Apart from the other lazy screens (`lazy-screens.ts`), so a boot
// mid-song waits for the stage alone, and each chunk is a smaller task to evaluate when it lands.
export { default as T04Stage } from './screens/T04Stage.svelte';
export { relinkStageAudio, stopStageAudio, watchStageCaps } from './stage/page-audio';
