/** The fleet. Physics, models, sound and UI all read these numbers. Names are ours; no real brands. */
import type { VehicleSpec } from './contracts';
const d = Math.PI / 180;
export const VEHICLES: Record<string, VehicleSpec> = {
  pike: {
    id: 'pike', name: 'Pike 44', class: 'scout', mass: 2150, com: [0, 0.78, 0.1], inertia: [3100, 3500, 850],
    boxes: [{ c: [0, 0.95, 0], h: [0.88, 0.37, 2.15] }, { c: [0, 1.6, -0.35], h: [0.76, 0.36, 1.1] }],
    axles: [
      { z: 1.4, halfTrack: 0.8, radius: 0.43, width: 0.28, steer: 36 * d, driven: 'awd', spring: 42e3, damper: 4200, travel: 0.3, mass: 110 },
      { z: -1.4, halfTrack: 0.8, radius: 0.43, width: 0.28, steer: 0, driven: 'always', spring: 42e3, damper: 4200, travel: 0.32, mass: 110 },
    ],
    engine: { power: 125e3, torque: 380, idle: 750, max: 4200 }, gears: [14, 32, 58, 88, 125], reverse: 16, tyre: { grip: 1, mud: 0.55 },
    intake: 0.95, tank: 70, burn: 26, winch: { points: [[0, 0.72, 2.2], [0, 0.72, -2.2]], length: 24, pull: 38e3 }, cabEye: [0.38, 1.62, 0.1],
  },
  moose: {
    id: 'moose', name: 'Moose 6', class: 'truck', mass: 9800, com: [0, 1.15, 0.55], inertia: [38e3, 41e3, 9200],
    boxes: [{ c: [0, 1.15, 0], h: [0.5, 0.25, 3.7] }, { c: [0, 1.95, 2.05], h: [1.18, 0.95, 1.05] }, { c: [0, 1.5, 3.4], h: [1.05, 0.42, 0.45] }, { c: [0, 1.45, -1.55], h: [1.22, 0.08, 2.15] }],
    axles: [
      { z: 2.55, halfTrack: 1.02, radius: 0.64, width: 0.42, steer: 34 * d, driven: 'awd', spring: 190e3, damper: 17e3, travel: 0.34, mass: 420 },
      { z: -1.25, halfTrack: 1.02, radius: 0.64, width: 0.42, steer: 0, driven: 'always', spring: 230e3, damper: 19e3, travel: 0.36, mass: 460 },
      { z: -2.65, halfTrack: 1.02, radius: 0.64, width: 0.42, steer: 0, driven: 'always', spring: 230e3, damper: 19e3, travel: 0.36, mass: 460 },
    ],
    engine: { power: 215e3, torque: 1250, idle: 620, max: 2400 }, gears: [7, 14, 25, 42, 64, 86], reverse: 9, tyre: { grip: 1, mud: 0.7 },
    intake: 1.5, tank: 210, burn: 62, winch: { points: [[0, 0.95, 3.9], [0, 0.95, -3.75]], length: 28, pull: 120e3 },
    bed: { c: [0, 1.55, -1.55], h: [1.15, 0.02, 2.05], slots: 2 }, hitch: [0, 0.9, -3.8], cabEye: [0.5, 2.45, 2.1],
  },
};
