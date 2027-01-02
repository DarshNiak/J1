/** Where the valley ends. No vehicle or thing has its middle further than this from the region's centre lines, in x or z. Free of other imports, for the save clamp. */
export const EDGE = 314;
/** Bumpers stop this much earlier, so that something pushed ahead still has room. */
export const ROOM = 2;
/** From here on the ground takes speed away, as needed to come to rest in time. */
export const BAND = 36;
/** Fastest way towards the edge with d metres left; beyond it, slowly back. */
export const allowed = (d: number): number => d > 0 ? Math.sqrt(8 * d) : Math.max(-0.6, d * 2);
