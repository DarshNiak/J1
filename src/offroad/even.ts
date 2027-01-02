/** Screens refresh at 120, 60 or 30 Hz but report it a little unevenly, and the physics runs in steps of 1/120 s. Without this a frame now and
 *  then gets a step too few or too many, and at speed the truck visibly jumps. */
export const even = (dt: number) => { const q = Math.round(dt * 120) / 120; return Math.abs(dt - q) < 0.0018 ? q : dt; };
