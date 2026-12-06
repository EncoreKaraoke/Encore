// THE ONE RULE FOR A SONG THAT WON'T PLAY: "the song isn't moving". A media error, a play() that rejects and leaves
// the element paused, and a file that stalls mid-song all look the same from here — the room means to play and the
// playhead does not move — so one timer covers all three, and the TV moves on instead of sitting over a silent room.
// The song player (stage/stageAudio.ts) runs it. See docs/FRONTEND.md#a-song-that-wont-play.

/** Still this long while the room means to play, and the TV reloads the source and asks once more: a wifi hiccup. */
export const STALL_RETRY_MS = 4000;
/** Still this long, and the song has failed. A cold load on the LAN measures ~740 ms, so this is over ten times that. */
export const STALL_FAIL_MS = 8000;
