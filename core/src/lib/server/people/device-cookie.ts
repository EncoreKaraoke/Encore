// The cookie a kept phone carries. Its own module, so other domains read it without reaching into the repository (#5852).

export const DEVICE_COOKIE = 'encore_device';
/** Over HTTPS the cookie takes the `__Host-` prefix, so a plain-HTTP sibling on this host cannot plant one. */
export const DEVICE_COOKIE_SECURE = `__Host-${DEVICE_COOKIE}`;
export const DEVICE_COOKIE_MAX_AGE_S = 365 * 86_400;
