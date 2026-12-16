// Single tap = has the ball (passing rhythm, instant). Double tap on the
// same tile = something happened, open the action grid. The first tap is
// registered immediately, never delayed to wait for a second one; this
// only decides whether a tap is the second half of a double tap.
export const DOUBLE_TAP_MS = 350;

export function createTapTracker(windowMs = DOUBLE_TAP_MS) {
  let lastKey = null;
  let lastAt = -Infinity;
  return {
    // Returns "double" when the same key was tapped within the window,
    // else "single". A double tap resets, so a third tap starts fresh.
    tap(key, now) {
      if (key === lastKey && now - lastAt <= windowMs) {
        lastKey = null;
        lastAt = -Infinity;
        return "double";
      }
      lastKey = key;
      lastAt = now;
      return "single";
    },
    reset() {
      lastKey = null;
      lastAt = -Infinity;
    },
  };
}
