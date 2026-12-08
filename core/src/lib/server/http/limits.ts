// Core's own listener caps what it reads (#3813). The adapter's BODY_SIZE_LIMIT applies only in its own server, which
// core never runs, so without these a cookieless caller's body or frame is read whole up to Bun's defaults.

/** Every HTTP request body. The largest real one, an admin's lyrics save, is tens of KB. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** Every /ws frame, a worker's included: frames carry refs and short trails, never media. */
export const MAX_FRAME_BYTES = 1024 * 1024;
