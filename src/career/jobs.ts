import type { GroundFeature, Marker, PropDef, PropKind, SiteDef, Soil } from '../contracts';
import type { JobDef } from './types';

const Q = Math.PI / 2;
// ---------- small builders ----------
const p = (id: string, kind: PropKind, x: number, z: number, yaw = 0, extra: Partial<PropDef> = {}): PropDef => ({ id, kind, x, z, yaw, ...extra });
/** A run of fence panels from (x,z), each 2.5 m, along X (dir 0) or Z (dir 1). */
const fence = (tag: string, x: number, z: number, n: number, along: 'x' | 'z'): PropDef[] =>
  Array.from({ length: n }, (_, i) => p(`${tag}${i}`, 'fence', along === 'x' ? x + i * 2.5 : x, along === 'z' ? z + i * 2.5 : z, along === 'x' ? 0 : Q));
const trees = (tag: string, ...at: [number, number][]): PropDef[] => at.map(([x, z], i) => p(`${tag}${i}`, 'tree', x, z, i * 1.3));
const cones = (tag: string, ...at: [number, number][]): PropDef[] => at.map(([x, z], i) => p(`${tag}${i}`, 'cone', x, z));
const road = (x: number, z: number, hx: number, hz: number, soil: Soil = 'asphalt', thickness = 0.08): GroundFeature => ({ type: 'paint', shape: { type: 'rect', x, z, hx, hz }, soil, thickness });
const pile = (x: number, z: number, r: number, height: number, soil: Soil): GroundFeature => ({ type: 'pile', shape: { type: 'circle', x, z, r }, height, soil });
const rough = (amp: number, scale = 9): GroundFeature => ({ type: 'noise', amp, scale });
const rect = (id: string, kind: Marker['kind'], x: number, z: number, hx: number, hz: number, label: string, more: Partial<Marker> & { yaw?: number } = {}): Marker => {
  const { yaw, ...rest } = more;
  return { id, kind, shape: { type: 'rect', x, z, hx, hz, yaw: yaw ?? 0 }, label, ...rest };
};
const spot = (id: string, kind: Marker['kind'], x: number, z: number, r: number, label: string): Marker => ({ id, kind, shape: { type: 'circle', x, z, r }, label });

const EARTH: SiteDef['layers'] = [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 2.2 }, { soil: 'gravel', thickness: 99 }];
const SANDY: SiteDef['layers'] = [{ soil: 'topsoil', thickness: 0.2 }, { soil: 'sand', thickness: 3 }, { soil: 'clay', thickness: 99 }];
const STONY: SiteDef['layers'] = [{ soil: 'gravel', thickness: 2.5 }, { soil: 'rock', thickness: 99 }];

// ---------- the hand-made jobs ----------
export const JOBS: JobDef[] = [
  // ===== 1 Old Biscuit =====
  {
    id: 'yard', chapter: 1, title: 'Round the Yard', client: 'Quill Groundworks', teaches: 'Driving and reversing', fee: 220, par: 120,
    brief: [
      { who: 'nora', text: 'That is Old Biscuit. Twenty-nine years old. She pulls left and the heater only does feet.' },
      { who: 'nora', text: 'Take her round the yard. If you can back her into her bay, you can have the keys.' },
    ],
    radio: [
      { stage: 2, line: { who: 'nora', text: 'Good. She turns tighter than you think. The front wheels do all the steering.' } },
      { stage: 4, line: { who: 'nora', text: 'Now the bay. Drive past it, stop, and back in. Slow is fine. Slow is free.' } },
    ],
    done: [{ who: 'nora', text: 'You missed the cones. My last lad kept one under the axle for a month. Keys are yours, kid.' }],
    tips: [{ stage: 1, tip: 'go' }, { stage: 2, tip: 'steer' }, { stage: 3, tip: 'look' }, { stage: 4, tip: 'reverse' }],
    objectives: [
      { id: 'a', stage: 1, kind: 'drive', marker: 'cp1', text: 'Drive to the gravel heap' },
      { id: 'b', stage: 2, kind: 'drive', marker: 'cp2', text: 'Round to the far gate' },
      { id: 'c', stage: 3, kind: 'drive', marker: 'cp3', text: 'Back up past the bay' },
      { id: 'd', stage: 4, kind: 'park', marker: 'bay', yaw: Q, text: 'Reverse into the bay and stop' },
    ],
    site: {
      id: 'yard', name: 'Quill Yard', seed: 11, biome: 'village', hour: 9, weather: 'clear', wetness: 0.1, layers: EARTH,
      ground: [rough(0.05, 14), road(0, 4, 26, 18, 'gravel', 0.15), pile(8, -16, 3, 1.6, 'gravel'), pile(18, -17, 2.4, 1.2, 'sand')],
      props: [
        p('shed', 'shed', -24, 4, Q), p('box', 'container', -24, 20, 0), p('loo', 'portaloo', -23, -2), p('wilk', 'truck', 22, 20, Math.PI),
        p('pal1', 'pallet', -12, 24), p('pal2', 'pallet', -10, 24.2, 0.1), p('brk', 'bricks', -7.5, 24), p('brl', 'barrel', -4, 24.5),
        ...cones('bay', [-20, 9.6], [-15, 9.6], [-20, 14.4], [-15, 14.4]), ...cones('c', [6, -3], [10, 7], [3, 10]),
        ...fence('fn', -26, 27, 20, 'x'), ...fence('fw', -28, -18, 17, 'z'), ...trees('t', [-32, -20], [-33, 2], [30, -24], [33, 8], [12, 32], [-14, 33]),
        p('house', 'house', 4, -30),
      ],
      spawn: { x: -14, z: -8, yaw: Q },
      markers: [spot('cp1', 'park', 2, -8, 3, 'Gravel heap'), spot('cp2', 'park', 17, 4, 3, 'Far gate'), spot('cp3', 'park', -4, 12, 3, 'Past the bay'), rect('bay', 'park', -17.5, 12, 2, 3.4, 'Bay', { yaw: Q })],
    },
  },
  {
    id: 'lane', chapter: 1, title: 'Mud on the Lane', client: 'Hollin Ferry parish', teaches: 'The loader', fee: 300, par: 330,
    brief: [
      { who: 'nora', text: 'The bank came down on Ferry Lane overnight. The school bus is due and the driver has opinions.' },
      { who: 'nora', text: 'Bucket flat on the road, drive in, crowd back, lift. Tip it on the verge, in the marked patch.' },
    ],
    radio: [
      { stage: 1, line: { who: 'nora', text: 'Let the wheels push the bucket in. The arms are for lifting, not for shoving.' } },
    ],
    done: [
      { who: 'client', name: 'Bus driver', text: 'Four minutes late. I have had worse. Cheers.' },
      { who: 'nora', text: 'First invoice. I would frame it, but we need the money.' },
    ],
    tips: [{ stage: 1, tip: 'loaderDown' }, { stage: 1, tip: 'loaderScoop' }, { stage: 1, tip: 'loaderTip' }],
    objectives: [
      { id: 'a', stage: 1, kind: 'level', marker: 'mud', level: 0, tol: 0.16, side: 'below', frac: 0.85, text: 'Clear the mud' },
      { id: 'b', stage: 1, kind: 'heap', marker: 'tip', m3: 2, text: 'Tip it on the verge' },
    ],
    site: {
      id: 'lane', name: 'Ferry Lane', seed: 12, biome: 'village', hour: 7.5, weather: 'cloudy', wetness: 0.45, layers: EARTH,
      ground: [road(0, 0, 39, 3.4), pile(4, 0, 2.4, 0.8, 'topsoil')],
      props: [
        ...fence('fs', -35, -5.5, 12, 'x'), ...fence('fs2', 12, -5.5, 9, 'x'), ...trees('t', [-20, 9], [-6, 15], [18, 10], [28, 14], [-28, -14], [20, -16]),
        p('house', 'house', -18, 24), p('house2', 'house', 20, 27, 0.2), p('sign', 'sign', -6, 4.6, Q), p('lamp', 'lamp', 14, 4.6), ...cones('c', [-3, 2.8], [-3, -2.8], [10.5, 2.8], [10.5, -2.8]),
      ],
      spawn: { x: -9, z: 0, yaw: Q },
      markers: [rect('mud', 'grade', 4, 0, 2.2, 2.2, 'Mud', { level: 0 }), rect('tip', 'dump', 5, 9.5, 4, 2.6, 'Tip here')],
    },
  },
  {
    id: 'drain', chapter: 1, title: "Mrs Abara's Drain", client: 'Ife Abara', teaches: 'Stabilisers and trenching', fee: 380, par: 270,
    brief: [
      { who: 'client', name: 'Ife Abara', text: 'Every time it rains my kitchen becomes a pond. I would like it to stop becoming a pond.' },
      { who: 'nora', text: 'Sixty deep, along the pegs. Spin the seat, legs down, and take small bites. The ground always wins an argument.' },
    ],
    radio: [
      { stage: 3, line: { who: 'nora', text: 'Legs are down, wheels are light. Now she digs instead of hopping.' } },
      { stage: 4, line: { who: 'nora', text: 'That is a proper trench. Legs up before you drive, or you will plough the lawn.' } },
    ],
    done: [
      { who: 'client', name: 'Ife Abara', text: 'It is draining. Listen to it! My brother has a farm, you know. Very wet farm.' },
      { who: 'nora', text: 'Hear that, kid? That is the sound of the next job.' },
    ],
    tips: [{ stage: 1, tip: 'seat' }, { stage: 2, tip: 'stabs' }, { stage: 3, tip: 'digReach' }, { stage: 3, tip: 'digCurl' }, { stage: 3, tip: 'digSwing' }, { stage: 3, tip: 'digMove' }, { stage: 4, tip: 'stabsUp' }],
    objectives: [
      { id: 's', stage: 1, kind: 'pose', pose: 'seatDig', text: 'Turn the seat to the backhoe' },
      { id: 'l', stage: 2, kind: 'pose', pose: 'stabsDown', text: 'Put both stabilisers down' },
      { id: 't', stage: 3, kind: 'trench', marker: 'tr', depth: 0.6, text: 'Dig the drain, 0.6\u00a0m' },
      { id: 'u', stage: 4, kind: 'pose', pose: 'stabsUp', text: 'Lift the stabilisers' },
    ],
    site: {
      id: 'drain', name: 'Abara Cottage', seed: 13, biome: 'village', hour: 11, weather: 'cloudy', wetness: 0.4, layers: EARTH,
      ground: [rough(0.04, 12), road(0, 20, 39, 3)],
      props: [
        p('house', 'house', 0, -18), p('shed', 'shed', 14, -16), ...fence('fw', -14, -24, 14, 'z'), ...fence('fe', 20, -24, 14, 'z'),
        ...trees('t', [-20, -10], [-9, 10], [26, -4], [12, 12], [-24, 10]), p('brl', 'barrel', 8, -12), p('car', 'car', 12, 15.5, Q), p('pipe', 'pipe', -7, -7, Q), p('sign', 'sign', 5, 15),
      ],
      spawn: { x: 0, z: -2.5, yaw: 0 },
      markers: [rect('tr', 'dig', 0, -7.9, 0.35, 1.7, 'Drain', { depth: 0.6 })],
    },
  },
  // ===== 2 Wet Ground =====
  {
    id: 'ditch', chapter: 2, title: 'The Long Ditch', client: 'Kola Abara', teaches: 'Moving along a trench', fee: 460, par: 420,
    brief: [
      { who: 'client', name: 'Kola Abara', text: 'My sister says you fixed her pond. I have a bigger pond. It used to be barley.' },
      { who: 'nora', text: 'Long ditch, eighty deep. Dig what you can reach, legs up, pull forward two metres, legs down. Repeat until rich.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'Keep the spoil a metre back from the edge, or it slides home again.' } }],
    done: [{ who: 'client', name: 'Kola Abara', text: 'Look at it go! I can see the barley. I can see the tops of it, at least.' }],
    tips: [{ stage: 1, tip: 'digMove' }, { stage: 1, tip: 'spoilBack' }],
    objectives: [{ id: 't', stage: 1, kind: 'trench', marker: 'tr', depth: 0.8, text: 'Dig the ditch, 0.8\u00a0m' }],
    site: {
      id: 'ditch', name: 'Abara Farm, low field', seed: 21, biome: 'farm', hour: 10, weather: 'rain', wetness: 0.7, layers: EARTH,
      ground: [rough(0.07, 8), { type: 'hole', shape: { type: 'circle', x: 0, z: -16, r: 4.5 }, depth: 0.7, soft: 2 }],
      props: [...fence('fn', -30, 24, 24, 'x'), ...fence('fw', -33, -20, 17, 'z'), ...trees('t', [-28, -26], [-10, 28], [14, 29], [30, 2], [29, -22]), p('shed', 'shed', 22, 15, Q), p('log', 'log', -10, -4, 0.5), p('log2', 'log', -11, -3, 0.9), p('brl', 'barrel', 17, 14)],
      spawn: { x: 0, z: -4, yaw: 0 },
      markers: [rect('tr', 'dig', 0, -8.5, 0.35, 2.6, 'Ditch', { depth: 0.8 })],
    },
  },
  {
    id: 'stone', chapter: 2, title: 'Six Tonnes of Stone', client: 'Kola Abara', teaches: 'Loading a truck', fee: 480, par: 330,
    brief: [
      { who: 'wilk', text: 'Wilk here. I drive the tipper. I have a flask, a radio play and a new paint job. Load the first two, mind the third.' },
      { who: 'nora', text: 'Come at the truck square, bucket high, then creep in. Tip over the middle of the bed.' },
    ],
    radio: [{ stage: 1, line: { who: 'wilk', text: 'Lift before you get close, please. I can see your bucket in my mirror and it is at eye level.' } }],
    done: [{ who: 'wilk', text: 'Six tonnes and no scratches. I will tell people. Quietly, so you stay cheap.' }],
    tips: [{ stage: 1, tip: 'truckHigh' }],
    objectives: [{ id: 'l', stage: 1, kind: 'load', prop: 'truck', tonnes: 6, text: 'Load stone into the truck' }],
    site: {
      id: 'stone', name: 'Abara Farm, track', seed: 22, biome: 'farm', hour: 14, weather: 'clear', wetness: 0.25, layers: EARTH,
      ground: [rough(0.04, 10), road(0, 0, 18, 14, 'gravel', 0.15), pile(-9, 2, 4, 2, 'gravel')],
      props: [p('truck', 'truck', 9, 2, 0), ...fence('fn', -25, 22, 20, 'x'), p('shed', 'shed', -22, -10), p('shed2', 'shed', -22, -14), ...trees('t', [-30, 6], [26, 16], [28, -12], [4, -26], [-12, -28]), p('pal', 'pallet', -17, -12), ...cones('c', [6, -4.5], [12, -4.5])],
      spawn: { x: 0, z: -7, yaw: -0.6 },
      markers: [rect('bed', 'dump', 9, 0.7, 1.15, 2.5, 'Truck bed')],
    },
  },
  {
    id: 'storm', chapter: 2, title: 'After the Gale', client: 'Kola Abara', teaches: 'Pushing and carrying', fee: 520, par: 300,
    brief: [
      { who: 'client', name: 'Kola Abara', text: 'The gale took five ash trees. I have sawn them up. The cows are using them as furniture.' },
      { who: 'nora', text: 'Low bucket, slow push. Four in the burn patch will do. And kid? Pell came by the yard again. With a surveyor.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'Push square on the middle of the log, or it spins off and laughs at you.' } }],
    done: [{ who: 'pell', text: 'Grant Pell, Pell Civil. Lovely old machine. When the lease is up I will buy her for the scrap. No hard feelings.' }, { who: 'nora', text: 'Hard feelings, actually.' }],
    tips: [{ stage: 1, tip: 'push' }],
    objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'burn', props: ['l1', 'l2', 'l3', 'l4', 'l5'], count: 4, text: 'Push four logs to the burn patch' }],
    site: {
      id: 'storm', name: 'Abara Farm, top field', seed: 23, biome: 'farm', hour: 17.5, weather: 'cloudy', wetness: 0.4, layers: EARTH,
      ground: [rough(0.08, 10)],
      props: [
        p('l1', 'log', -6, 2, 0.1), p('l2', 'log', 0, 5, -0.15), p('l3', 'log', 6, 3, 0.2), p('l4', 'log', -3, -2, 0), p('l5', 'log', 4, -3, -0.1),
        ...fence('fn', -30, 27, 24, 'x'), ...trees('t', [-25, 20], [-18, 23], [20, 22], [27, 12], [-28, -4], [30, -20]), p('shed', 'shed', -24, -22),
      ],
      spawn: { x: 0, z: -12, yaw: 0 },
      markers: [rect('burn', 'place', 0, 17, 8, 4, 'Burn patch')],
    },
  },
  {
    id: 'feed', chapter: 2, title: 'Feed Day', client: 'Kola Abara', teaches: 'Pallet forks', fee: 500, par: 260, tools: ['forks'], lend: ['forks'],
    brief: [
      { who: 'client', name: 'Kola Abara', text: 'The feed came. The driver put it where he stopped, which is where the cows are not.' },
      { who: 'dev', text: 'I have hung my forks on her for the day. They are on loan. I know exactly how straight they are.' },
      { who: 'nora', text: 'Tines flat and low, drive right in, tip back, then lift. Carry it by your knees, not over your head.' },
    ],
    radio: [
      { stage: 1, line: { who: 'nora', text: 'If a pallet ends up on its side, do not swear at it. Push it high up, from the side its top is facing.' } },
    ],
    done: [
      { who: 'client', name: 'Kola Abara', text: 'Two pallets, no split bags. The last man left a trail. The crows still ask about him.' },
      { who: 'dev', text: 'Still straight. You may borrow my spanners one day. Not soon.' },
    ],
    tips: [{ stage: 1, tip: 'forksIn' }, { stage: 1, tip: 'forksLift' }, { stage: 1, tip: 'forksDown' }],
    objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'store', props: ['p1', 'p2'], count: 2, text: 'Carry both pallets to the store' }],
    site: {
      id: 'feed', name: 'Abara Farm, yard', seed: 24, biome: 'farm', hour: 7.5, weather: 'clear', wetness: 0.2, layers: EARTH,
      ground: [road(3, 3, 17, 14, 'gravel', 0.15)],
      props: [
        p('p1', 'pallet', -3, 9), p('p2', 'pallet', 1.5, 9.5), p('shed', 'shed', 19, -3, Q), p('shed2', 'shed', 19, 2, Q), p('brl', 'barrel', 16, 7.5), p('brl2', 'barrel', 16.6, 8.4, 0.5), p('log', 'log', -16, -8, 0.7),
        ...fence('fn', -25, 22, 20, 'x'), ...fence('fw', -25, -18, 16, 'z'), ...trees('t', [-30, 8], [-12, 28], [20, 28], [30, -12], [6, -24], [-14, -24]),
      ],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('store', 'place', 12, 1, 2.4, 2.6, 'Feed store')],
    },
  },
  // ===== 3 What Lies Under =====
  {
    id: 'footings', chapter: 3, title: 'Two Footings', client: 'Larch Close Homes', teaches: 'Accurate depth', fee: 620, par: 480,
    brief: [
      { who: 'imani', text: 'Imani Osei, county engineer. Two footings, seventy deep. Not eighty. Concrete costs money and I check.' },
      { who: 'nora', text: 'She does check. Watch the staff on your screen. Stop when the pointer meets the line.' },
    ],
    radio: [{ stage: 1, line: { who: 'imani', text: 'If you go too deep, do not hide it with loose fill. I have a stick.' } }],
    done: [{ who: 'imani', text: 'Flat, straight, on depth. I will put a good word in the file. The file is quite small.' }],
    tips: [{ stage: 1, tip: 'staff' }],
    objectives: [
      { id: 'a', stage: 1, kind: 'trench', marker: 'f1', depth: 0.7, text: 'Left footing, 0.7\u00a0m' },
      { id: 'b', stage: 1, kind: 'trench', marker: 'f2', depth: 0.7, text: 'Right footing, 0.7\u00a0m' },
    ],
    site: {
      id: 'footings', name: 'Larch Close, plot 7', seed: 31, biome: 'suburb', hour: 9, weather: 'clear', wetness: 0.2, layers: EARTH,
      ground: [rough(0.03, 12), road(0, 24, 39, 3.2)],
      props: [
        p('house', 'house', -20, -12), p('house2', 'house', 20, -12), ...fence('fw', -12, -26, 12, 'z'), ...fence('fe', 12, -26, 12, 'z'), p('pal', 'pallet', 8, 8), p('brk', 'bricks', 9.5, 8.2), p('brk2', 'bricks', 9.5, 9.6), p('loo', 'portaloo', -9, 12),
        p('car', 'car', 16, 19, Q), p('lamp', 'lamp', -4, 19.5), p('lamp2', 'lamp', 26, 19.5), ...trees('t', [-28, 12], [28, 10], [-4, -32]),
      ],
      spawn: { x: -2.5, z: -2, yaw: 0 },
      markers: [rect('f1', 'dig', -2.5, -7.2, 0.35, 1.4, 'Footing', { depth: 0.7 }), rect('f2', 'dig', 2.5, -7.2, 0.35, 1.4, 'Footing', { depth: 0.7 })],
    },
  },
  {
    id: 'cable', chapter: 3, title: 'Mind the Cable', client: 'Larch Close Homes', teaches: 'Working round a live cable', fee: 700, par: 450, strikeFails: true, services: 'Live electric cable, 0.55 m down, between the two digs',
    brief: [
      { who: 'imani', text: 'There is a live cable across this trench, fifty-five down. Dig each side. My crew does the middle by hand.' },
      { who: 'nora', text: 'Never curl toward a cable. Never reach over one. If you think you felt something, you did.' },
    ],
    radio: [{ stage: 1, line: { who: 'imani', text: 'Two cones and two signs mark the cable. Stay out from between them and we will get along.' } }],
    done: [{ who: 'imani', text: 'The lights on Larch Close are still on. That is my favourite kind of report.' }],
    tips: [{ stage: 1, tip: 'cable' }],
    objectives: [
      { id: 'a', stage: 1, kind: 'trench', marker: 'n', depth: 0.7, text: 'Near side, 0.7\u00a0m' },
      { id: 'b', stage: 1, kind: 'trench', marker: 'f', depth: 0.7, text: 'Far side, 0.7\u00a0m' },
    ],
    site: {
      id: 'cable', name: 'Larch Close, number 12', seed: 32, biome: 'suburb', hour: 13, weather: 'cloudy', wetness: 0.3, layers: EARTH,
      ground: [rough(0.03, 12), road(0, 22, 39, 3.2)],
      props: [
        p('cab1', 'buried_cable', 0, -8.6, 0, { y: -0.61 }), p('cab2', 'buried_cable', 6, -8.6, 0, { y: -0.61 }), p('cab3', 'buried_cable', -6, -8.6, 0, { y: -0.61 }),
        ...cones('c', [-1.6, -8.6], [1.6, -8.6]), p('sg', 'sign', 3.4, -8.6), p('sg2', 'sign', -3.4, -8.6), p('house', 'house', -19, -10), p('house2', 'house', 20, -12), p('car', 'car', -14, 17.5, Q), p('car2', 'car', 13, 17.5, -Q),
        ...fence('fb', -13, -24, 11, 'x'), ...trees('t', [-28, 8], [27, 6], [8, 12], [-4, -30]), p('lamp', 'lamp', 0, 18), p('hyd', 'hydrant', 22, 18),
      ],
      spawn: { x: 0, z: -1, yaw: 0 },
      markers: [rect('n', 'dig', 0, -6.4, 0.35, 1, 'Near side', { depth: 0.7 }), rect('f', 'dig', 0, -10.8, 0.35, 1, 'Far side', { depth: 0.7 })],
    },
  },
  {
    id: 'septic', chapter: 3, title: 'The Septic Pit', client: 'Ruth and Alan Moss', teaches: 'A deep pit', fee: 820, par: 420,
    brief: [
      { who: 'client', name: 'Ruth Moss', text: 'We were told there was mains drainage. There was not mains drainage. We have been very brave about it.' },
      { who: 'nora', text: 'Metre twenty deep, square sides. Work it in strips and put the spoil well clear. Nobody climbs in. Ever.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'When it stops coming easy, you are in clay. Shorter bites, more curl.' } }],
    done: [{ who: 'client', name: 'Ruth Moss', text: 'It is a beautiful hole. Alan has taken a photograph. We are so looking forward to not thinking about it.' }, { who: 'nora', text: 'Two more months like that and the lease is covered.' }],
    tips: [{ stage: 1, tip: 'strips' }],
    objectives: [{ id: 'p', stage: 1, kind: 'pit', marker: 'pit', depth: 1.2, frac: 0.8, text: 'Dig the pit, 1.2\u00a0m' }],
    site: {
      id: 'septic', name: 'Moss Cottage', seed: 33, biome: 'suburb', hour: 16, weather: 'clear', wetness: 0.25, layers: EARTH,
      ground: [rough(0.05, 10), road(-24, 0, 3, 39, 'gravel', 0.12)],
      props: [p('house', 'house', 14, 12, -0.2), p('shed', 'shed', 17, -4), ...fence('fn', -14, -22, 14, 'x'), ...trees('t', [-12, 16], [-14, -15], [26, -14], [4, 22], [30, 4]), p('car', 'car', -18, 8), p('pipe', 'pipe', 6, -12, 0.3), p('brl', 'barrel', 14, -5)],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('pit', 'dig', 0, -5.6, 0.7, 0.7, 'Septic pit', { depth: 1.2 })],
    },
  },
  {
    id: 'patio', chapter: 3, title: 'The Old Patio', client: 'Larch Close, number 9', teaches: 'The breaker', fee: 760, par: 420, tools: ['breaker'], lend: ['breaker'],
    brief: [
      { who: 'client', name: 'Number 9', text: 'My uncle poured that patio in one weekend. He did not believe in doing things twice.' },
      { who: 'dev', text: 'So I am lending you the breaker. She goes where the back bucket was. Keep the point upright and lean on it.' },
      { who: 'nora', text: 'Crack the whole slab. Then turn round and take the rubble off with the front bucket.' },
    ],
    radio: [
      { stage: 1, line: { who: 'dev', text: 'Press first, then hammer. If she rattles in thin air, that is my bushes you are spending.' } },
      { stage: 2, line: { who: 'nora', text: 'That is a slab no longer. Legs up, come round, and scoop it off. Tip it in the patch.' } },
    ],
    done: [
      { who: 'client', name: 'Number 9', text: 'There was a newspaper under it. He had done the crossword and got it wrong.' },
      { who: 'dev', text: 'Point is still sharp. I can sell you one just like it, if you ever stop buying paint.' },
    ],
    tips: [{ stage: 1, tip: 'breakStand' }, { stage: 1, tip: 'breakPress' }, { stage: 1, tip: 'breakMove' }, { stage: 2, tip: 'stabsUp' }],
    objectives: [
      { id: 'b', stage: 1, kind: 'break', marker: 'slab', depth: 0.14, frac: 0.9, text: 'Break up the patio' },
      { id: 'h', stage: 2, kind: 'heap', marker: 'tip', m3: 0.3, text: 'Scoop the rubble into the patch' },
    ],
    site: {
      id: 'patio', name: 'Larch Close, number 9', seed: 34, biome: 'suburb', hour: 10.5, weather: 'clear', wetness: 0.15, layers: EARTH,
      ground: [road(0, 24, 39, 3.2), road(0, -5, 0.9, 0.7, 'concrete', 0.14)],
      props: [
        p('house', 'house', -15, -14, 0.1), p('house2', 'house', 22, -12), p('shed', 'shed', 13, -17), ...fence('fb', -14, -22, 11, 'x'), ...trees('t', [-26, 8], [27, 8], [3, -28], [-20, 14]),
        p('car', 'car', -12, 19.5, Q), p('lamp', 'lamp', 4, 19.5), p('loo', 'portaloo', -11, 9), p('brk', 'bricks', -12, 5), p('pal', 'pallet', -13, 2.5),
      ],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('slab', 'dig', 0, -5, 1, 0.8, 'Patio', { depth: 0.14 }), rect('tip', 'dump', 10, -6, 2.6, 3.4, 'Tip here')],
    },
  },
  // ===== 4 Stone =====
  {
    id: 'hopper', chapter: 4, title: 'By the Tonne', client: 'Gannet Quarry', teaches: 'Fast truck loading', fee: 900, par: 420,
    brief: [
      { who: 'wilk', text: 'Seven tonnes, please. The quarry pays me to sit here and I have finished the crossword.' },
      { who: 'nora', text: 'Short V between heap and truck. Lift while you turn, not before. High load on a side slope is how machines end up on their ear.' },
    ],
    radio: [{ stage: 1, line: { who: 'wilk', text: 'Spread it along the bed. She sulks when it is all on the back axle.' } }],
    done: [{ who: 'wilk', text: 'Seven tonnes. Pell sends a machine twice your size and it takes him longer. I may have said so to his face.' }],
    tips: [{ stage: 1, tip: 'vee' }],
    objectives: [{ id: 'l', stage: 1, kind: 'load', prop: 'truck', tonnes: 7, text: 'Load the truck' }],
    site: {
      id: 'hopper', name: 'Gannet Quarry, stockpile', seed: 41, biome: 'quarry', hour: 8, weather: 'clear', wetness: 0.1, layers: STONY,
      ground: [rough(0.06, 7), { type: 'slope', dirX: 0, dirZ: 1, grade: 0.03 }, pile(-10, 3, 5.5, 2.8, 'gravel'), pile(-20, 14, 5, 2.5, 'sand')],
      props: [p('truck', 'truck', 7, 3, 0), p('box', 'container', 24, -12, Q), p('loo', 'portaloo', 20, -12), p('b1', 'boulder', 16, 18), p('b2', 'boulder', 18, 19), p('b3', 'boulder', 17, 16.5), ...cones('c', [4, -4.5], [10, -4.5]), p('lamp', 'lamp', 20, -8)],
      spawn: { x: 0, z: -8, yaw: -0.6 },
      markers: [rect('bed', 'dump', 7, 1.7, 1.15, 2.5, 'Truck bed')],
    },
  },
  {
    id: 'haul', chapter: 4, title: 'The Haul Road', client: 'Gannet Quarry', teaches: 'Slopes', fee: 980, par: 400,
    brief: [
      { who: 'client', name: 'Quarry foreman', text: 'Rockfall on the haul road. Five of them, near enough a tonne each. Get four into the catch bay and I can send trucks up.' },
      { who: 'nora', text: 'Bucket low, straight up and down the slope. Never turn across it with a load. If the tip light comes on, put the bucket down first.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'Low gear. Let the engine hold her, not the brakes.' } }],
    done: [{ who: 'client', name: 'Quarry foreman', text: 'Road is open. You can come back. I do not say that much.' }],
    tips: [{ stage: 1, tip: 'slope' }],
    objectives: [
      { id: 'p', stage: 1, kind: 'place', marker: 'catch', props: ['b1', 'b2', 'b3', 'b4', 'b5'], count: 4, text: 'Push four boulders into the catch bay' },
      { id: 'k', stage: 2, kind: 'park', marker: 'top', text: 'Park at the top of the road' },
    ],
    site: {
      id: 'haul', name: 'Gannet Quarry, haul road', seed: 42, biome: 'quarry', hour: 15, weather: 'cloudy', wetness: 0.2, layers: STONY,
      ground: [rough(0.05, 8), { type: 'slope', dirX: 0, dirZ: 1, grade: 0.14 }],
      props: [
        p('b1', 'boulder', -2.5, 2), p('b2', 'boulder', 1.5, 4), p('b3', 'boulder', -0.5, 8), p('b4', 'boulder', 2.5, 10), p('b5', 'boulder', -2.5, 12),
        p('w1', 'barrier', -6.5, 0, Q), p('w2', 'barrier', -6.5, 5, Q), p('w3', 'barrier', -6.5, 10, Q), p('w4', 'barrier', 6.5, 0, Q), p('w5', 'barrier', 6.5, 5, Q), p('w6', 'barrier', 6.5, 10, Q), p('box', 'container', 20, -20), p('sg', 'sign', 5, -14),
      ],
      spawn: { x: 0, z: 22, yaw: Math.PI },
      markers: [rect('catch', 'place', 0, -10, 6, 5, 'Catch bay'), rect('top', 'park', 0, 22, 2.6, 4, 'Top')],
    },
  },
  {
    id: 'sump', chapter: 4, title: 'Dewatering', client: 'Gannet Quarry', teaches: 'Mud and soft ground', fee: 1080, par: 660,
    brief: [
      { who: 'client', name: 'Quarry foreman', text: 'The low bench is a swamp. I need a sump for the pump, and a channel to feed it.' },
      { who: 'dev', text: 'Dev, from the garage. Front axle for mud, diff lock for real mud. If the wheels spin, stop. Spinning is digging with the wrong end.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'If she bogs, use the backhoe to push yourself along. Old trick. Looks terrible, works every time.' } }],
    done: [{ who: 'nora', text: 'That is the lease paid. In full. I walked it round to the office myself, hip and all.' }, { who: 'pell', text: 'Congratulations on the shed. I have just won Route 9. Do wave when I drive past.' }],
    tips: [{ stage: 1, tip: 'mud' }],
    objectives: [
      { id: 's', stage: 1, kind: 'pit', marker: 'sump', depth: 1.1, frac: 0.75, text: 'Dig the sump, 1.1\u00a0m' },
      { id: 'c', stage: 1, kind: 'trench', marker: 'ch', depth: 0.5, text: 'Cut the feed channel, 0.5\u00a0m' },
    ],
    site: {
      id: 'sump', name: 'Gannet Quarry, low bench', seed: 43, biome: 'quarry', hour: 12, weather: 'rain', wetness: 0.9,
      layers: [{ soil: 'clay', thickness: 2.4 }, { soil: 'rock', thickness: 99 }],
      ground: [rough(0.09, 6), { type: 'hole', shape: { type: 'circle', x: 2, z: -14, r: 6 }, depth: 0.35, soft: 3 }],
      props: [p('pump', 'container', 14, 6), p('pp1', 'pipe', 10, -2, 1.2), p('pp2', 'pipe', 11, -3, 1.3), p('b1', 'boulder', -12, -8), p('b2', 'boulder', -13, -6.5), p('lamp', 'lamp', 9, 4), p('loo', 'portaloo', 15, 11), ...cones('c', [-5, -2], [5, -2])],
      spawn: { x: 0, z: 1, yaw: 0 },
      markers: [rect('sump', 'dig', 0, -4.8, 0.65, 0.65, 'Sump', { depth: 1.1 }), rect('ch', 'dig', 0, -6.9, 0.35, 1.2, 'Channel', { depth: 0.5 })],
    },
  },
  {
    id: 'rib', chapter: 4, title: 'The Hard Rib', client: 'Gannet Quarry', teaches: 'Changing tools on site', fee: 1100, par: 400, tools: ['breaker'],
    brief: [
      { who: 'nora', text: 'They want a pipe trench across the bench, and there is a rib of rock lying right across the line.' },
      { who: 'nora', text: 'Break it first. Then stop, pause, and put the digging bucket back on. A breaker is a poor spoon.' },
      { who: 'wilk', text: 'The last crew used language on it. The rock did not mind.' },
    ],
    radio: [
      { stage: 1, line: { who: 'nora', text: 'Break it wider than your bucket, corners too. The ring shows you any piece that is still whole.' } },
      { stage: 2, line: { who: 'nora', text: 'She is rubble. Pause, swap the breaker for the bucket, and dig it out.' } },
    ],
    done: [
      { who: 'wilk', text: 'I drove over the pipe with nine tonnes on. It did not notice. I did not breathe.' },
      { who: 'nora', text: 'Two tools, one hole, no swearing on the radio. You are getting expensive.' },
    ],
    tips: [{ stage: 1, tip: 'breakStand' }, { stage: 1, tip: 'breakPress' }, { stage: 1, tip: 'breakMove' }, { stage: 2, tip: 'swapTool' }],
    objectives: [
      { id: 'b', stage: 1, kind: 'break', marker: 'rib', depth: 0.24, frac: 1, text: 'Break the rock, 0.24\u00a0m' },
      { id: 't', stage: 2, kind: 'trench', marker: 'tr', depth: 0.6, text: 'Dig the trench, 0.6\u00a0m' },
    ],
    site: {
      id: 'rib', name: 'Gannet Quarry, middle bench', seed: 44, biome: 'quarry', hour: 16.5, weather: 'cloudy', wetness: 0.15, layers: [{ soil: 'clay', thickness: 2.4 }, { soil: 'rock', thickness: 99 }],
      ground: [rough(0.03, 9), road(0, -5.2, 0.6, 0.6, 'rock', 0.24)],
      props: [
        p('pp1', 'pipe', 9, 3, 0.3), p('pp2', 'pipe', 9.4, 4.2, 0.35), p('box', 'container', -20, -12, Q), p('loo', 'portaloo', -17, -6), p('b1', 'boulder', 13, -13), p('b2', 'boulder', 15, -12), p('b3', 'boulder', 14, -10.5), p('lamp', 'lamp', -9, 8),
        ...cones('c', [-3.5, -11], [3.5, -11]), p('w1', 'barrier', -4, 16), p('w2', 'barrier', 0, 16), p('w3', 'barrier', 4, 16), p('truck', 'truck', 18, 12, 0.5),
      ],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('rib', 'dig', 0, -5.2, 0.7, 0.7, 'Rock', { depth: 0.24 }), rect('tr', 'dig', 0, -5.3, 0.35, 1.5, 'Trench', { depth: 0.6 })],
    },
  },
  // ===== 5 Night Shift =====
  {
    id: 'main', chapter: 5, title: 'Burst Main', client: 'County Water', teaches: 'Digging against the clock', fee: 1400, par: 600, timeLimit: 1080, strikeFails: true, services: 'Water main, top 0.7 m down, between the two digs',
    brief: [
      { who: 'imani', text: 'Burst main under Route 9. Pell struck it, then went home. Two hundred houses with dry taps.' },
      { who: 'imani', text: 'I need a slot down each side of the pipe so the crew can clamp it. Eighteen minutes before the pressure drops at the hospital.' },
      { who: 'nora', text: 'Kid. Quick is smooth. Do not touch the pipe.' },
    ],
    radio: [{ stage: 1, line: { who: 'imani', text: 'Through the tarmac first, teeth down, short pulls. The pipe runs between your two slots.' } }],
    done: [{ who: 'imani', text: 'Pressure is back. The hospital says thank you. Officially I say it too.' }],
    tips: [{ stage: 1, tip: 'asphalt' }],
    objectives: [
      { id: 'a', stage: 1, kind: 'trench', marker: 'l', depth: 0.8, text: 'Right-hand slot, 0.8\u00a0m' },
      { id: 'b', stage: 1, kind: 'trench', marker: 'r', depth: 0.8, text: 'Left-hand slot, 0.8\u00a0m' },
    ],
    site: {
      id: 'main', name: 'Route 9, junction 4', seed: 51, biome: 'highway', hour: 22, weather: 'rain', wetness: 0.6, layers: [{ soil: 'topsoil', thickness: 0.15 }, { soil: 'clay', thickness: 3 }, { soil: 'gravel', thickness: 99 }],
      ground: [road(0, 0, 6, 39)],
      props: [
        p('wm1', 'buried_pipe', 0, -7, Q, { y: -1 }), p('wm2', 'buried_pipe', 0, -13, Q, { y: -1 }), p('wm3', 'buried_pipe', 0, -1, Q, { y: -1 }),
        ...cones('c', [-5, -2], [-5, -6], [-5, -10], [5, -2], [5, -6], [5, -10], [-3, -13], [0, -13], [3, -13]), p('lp1', 'lamp', -7.5, -6), p('lp2', 'lamp', 7.5, -6), p('lp3', 'lamp', -7.5, 14), p('lp4', 'lamp', 7.5, 14),
        p('b1', 'barrier', -3.4, 16), p('b2', 'barrier', 0, 16), p('b3', 'barrier', 3.4, 16), p('sg', 'sign', -4.8, 14.5), p('truck', 'truck', 10.5, 5), p('hyd', 'hydrant', -8, 2), ...trees('t', [-18, 8], [18, -14], [-20, -18]),
      ],
      spawn: { x: -0.95, z: 0, yaw: 0 },
      markers: [rect('l', 'dig', 0.95, -6.2, 0.3, 0.9, 'Slot', { depth: 0.8 }), rect('r', 'dig', -0.95, -6.2, 0.3, 0.9, 'Slot', { depth: 0.8 })],
    },
  },
  {
    id: 'culvert', chapter: 5, title: 'Pipe in the Ground', client: 'County Highways', teaches: 'Laying and burying pipe', fee: 1500, par: 480,
    brief: [
      { who: 'imani', text: 'Pell left the verge drain unfinished. And unstarted. Trench, pipe, cover. In that order.' },
      { who: 'nora', text: 'Pipe is on one side, so spoil goes on the other. Then come round and nudge it with the loader until it rolls in.' },
    ],
    radio: [
      { stage: 2, line: { who: 'nora', text: 'Now the pipe. Gentle push, square on, and let it drop.' } },
      { stage: 3, line: { who: 'nora', text: 'Cover it over. Scoop from the pipe gravel heap and tip it in from the side. Two or three buckets.' } },
    ],
    done: [{ who: 'imani', text: 'The county would like to talk about the rest of Route 9. All of it. Bring whoever does your paperwork.' }, { who: 'nora', text: 'That is me. I do the paperwork. Oh no.' }],
    tips: [{ stage: 1, tip: 'spoilLeft' }, { stage: 2, tip: 'rollPipe' }, { stage: 3, tip: 'backfill' }],
    objectives: [
      { id: 't', stage: 1, kind: 'trench', marker: 'tr', depth: 0.7, text: 'Dig the trench, 0.7\u00a0m' },
      { id: 'p', stage: 2, kind: 'place', marker: 'lay', props: ['pipe', 'pipe2', 'pipe3'], count: 1, below: 0.25, text: 'Roll a pipe into the trench' },
      { id: 'f', stage: 3, kind: 'level', marker: 'tr', level: 'original', tol: 0.28, side: 'above', frac: 0.5, text: 'Backfill over the pipe' },
    ],
    site: {
      id: 'culvert', name: 'Route 9, north verge', seed: 52, biome: 'highway', hour: 6, weather: 'fog', wetness: 0.35, layers: EARTH,
      ground: [rough(0.03, 12), road(18, 0, 6, 39), pile(-12, 3, 2.3, 1.2, 'gravel')],
      props: [
        p('pipe', 'pipe', -5.5, -8.2, Q), p('pipe2', 'pipe', -14, 9.9, 0.1), p('pipe3', 'pipe', -14, 11.1, 0.05), p('b1', 'barrier', 17, -14, Q), p('b2', 'barrier', 17, -9, Q), p('b3', 'barrier', 17, -4, Q), p('b4', 'barrier', 17, 1, Q),
        p('lp1', 'lamp', 25, -12), p('lp2', 'lamp', 25, 12), p('sg', 'sign', 16, 8), ...trees('t', [-18, -18], [-22, -2], [-16, 20]), ...fence('fw', -28, -20, 15, 'z'),
      ],
      spawn: { x: 0, z: -2, yaw: 0 },
      markers: [rect('tr', 'dig', 0, -8.2, 0.4, 2, 'Trench', { depth: 0.7 }), rect('lay', 'place', 0, -8.2, 0.8, 2.5, 'Pipe')],
    },
  },
  {
    id: 'reinstate', chapter: 5, title: 'Put It Back', client: 'County Highways', teaches: 'Backfilling and grading', fee: 1600, par: 210,
    brief: [
      { who: 'imani', text: 'Every contractor digs holes. I hire the ones who fill them in. Level with the road, please. Traffic at seven.' },
      { who: 'nora', text: 'Fill it a touch high, then drag the bucket backwards to skim it flat. Bucket edge down, no weight on it.' },
    ],
    radio: [{ stage: 1, line: { who: 'nora', text: 'Back-dragging. It looks like nothing. It is the difference between a job and a good job.' } }],
    done: [{ who: 'pell', text: 'They took the rest of Route 9 off me. Gave it to you. I suppose you think that is funny.' }, { who: 'nora', text: 'We do, Grant. We really do.' }],
    tips: [{ stage: 1, tip: 'backdrag' }],
    objectives: [{ id: 'g', stage: 1, kind: 'level', marker: 'fill', level: 0, tol: 0.18, side: 'both', frac: 0.65, text: 'Fill level with the road' }],
    site: {
      id: 'reinstate', name: 'Route 9, junction 4', seed: 53, biome: 'highway', hour: 5.5, weather: 'clear', wetness: 0.2, layers: EARTH,
      ground: [road(0, 0, 39, 6), { type: 'hole', shape: { type: 'rect', x: 4, z: 0, hx: 1.6, hz: 1.6 }, depth: 0.35, soft: 0.3 }, pile(-0.6, 0, 2.4, 0.95, 'gravel')],
      props: [...cones('c', [8, 4], [8, -4], [-14, 4.5], [-14, -4.5]), p('b1', 'barrier', 22, -3, Q), p('b2', 'barrier', 22, 0, Q), p('b3', 'barrier', 22, 3, Q), p('lp1', 'lamp', -12, 7.5), p('lp2', 'lamp', 12, 7.5), p('truck', 'truck', -20, 10.5, Q), ...trees('t', [-20, -18], [10, -20], [25, 20])],
      spawn: { x: -11, z: 0, yaw: Q },
      markers: [rect('fill', 'grade', 4, 0, 1.6, 1.6, 'Fill level', { level: 0 })],
    },
  },
  {
    id: 'pipes', chapter: 5, title: 'Night Delivery', client: 'County Highways', teaches: 'Long loads in tight places', fee: 1550, par: 320, tools: ['forks'],
    brief: [
      { who: 'imani', text: 'The pipe lorry came an hour early and left them in the live lane. It opens at six.' },
      { who: 'imani', text: 'Two of them on the rack area inside the barriers, please. The third can wait for the day shift.' },
      { who: 'nora', text: 'They are three metres long and you are not. Get the middle of the pipe on the forks and turn wide.' },
    ],
    radio: [
      { stage: 1, line: { who: 'nora', text: 'Tip back a touch before you lift, or it will roll off and go to the seaside.' } },
    ],
    done: [
      { who: 'imani', text: 'Lane clear at ten to six. I saw the first car go through. He waved. I think it was a wave.' },
    ],
    tips: [{ stage: 1, tip: 'forksLong' }, { stage: 1, tip: 'forksDown' }],
    objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'rack', props: ['p1', 'p2', 'p3'], count: 2, text: 'Carry two pipes to the rack' }],
    site: {
      id: 'pipes', name: 'Route 9, northbound', seed: 54, biome: 'highway', hour: 4.5, weather: 'clear', wetness: 0.15, layers: EARTH,
      ground: [road(0, 6, 5, 39), road(14, 0, 9, 9, 'gravel', 0.15)],
      props: [
        p('p1', 'pipe', 0, 9), p('p2', 'pipe', 0.3, 11, 0.04), p('p3', 'pipe', -0.2, 13, -0.03), p('b1', 'barrier', 7, 8.5, Q), p('b2', 'barrier', 7, 11, Q), p('b3', 'barrier', 7, -8.5, Q), p('b4', 'barrier', 7, -11, Q), ...cones('c', [-4.4, 4], [-4.4, 9], [-4.4, 14], [-4.4, -4]),
        p('lp1', 'lamp', -7, 2), p('lp2', 'lamp', -7, 18), p('lp3', 'lamp', 21, 11), p('sg', 'sign', -3.5, 19), p('box', 'container', 21, -6), ...trees('t', [-16, 10], [-20, -12], [28, 18], [24, -20]),
      ],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('rack', 'place', 14.5, 0.5, 3, 3.2, 'Pipe rack')],
    },
  },
  // ===== 6 The Cut =====
  {
    id: 'seawall', chapter: 6, title: 'Blocks for the Wall', client: 'Saltmere harbour', teaches: 'Heavy loads, placed', fee: 1900, par: 180,
    brief: [
      { who: 'client', name: 'Harbour master', text: 'Forecast is a surge on top of a spring tide. I have four gaps in my sea wall and four concrete blocks.' },
      { who: 'nora', text: 'A tonne each. Push them along the sand, do not try to be clever. And watch the soft stuff near the water.' },
    ],
    radio: [{ stage: 1, line: { who: 'client', name: 'Harbour master', text: 'Anywhere on the marked line will do. The sea is not fussy and nor am I.' } }],
    done: [{ who: 'client', name: 'Harbour master', text: 'That will hold the harbour. It is the road I am worried about. Nobody is watching the road.' }],
    tips: [{ stage: 1, tip: 'push' }],
    objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'wall', props: ['k1', 'k2', 'k3', 'k4'], count: 4, text: 'Push blocks to the wall line' }],
    site: {
      id: 'seawall', name: 'Saltmere harbour', seed: 61, biome: 'coast', hour: 15, weather: 'cloudy', wetness: 0.4, layers: SANDY,
      ground: [rough(0.05, 9)],
      props: [
        p('k1', 'concrete_block', -7, 0, 0.1), p('k2', 'concrete_block', -2.5, -1, 0), p('k3', 'concrete_block', 2.5, 0, -0.1), p('k4', 'concrete_block', 7, -1, 0.05),
        p('w1', 'wall', -14, 15), p('w2', 'wall', -18, 15), p('w3', 'wall', 14, 15), p('w4', 'wall', 18, 15), p('box', 'container', -22, -10), p('car', 'car', 20, -16), p('shed', 'shed', 24, -6), p('lamp', 'lamp', -12, -12), p('brl', 'barrel', -19, -9),
      ],
      spawn: { x: 0, z: -11, yaw: 0 },
      markers: [rect('wall', 'place', 0, 14, 11, 3, 'Wall line')],
    },
  },
  {
    id: 'slip', chapter: 6, title: 'The Only Road Out', client: 'County emergency desk', teaches: 'Everything you know, quickly', fee: 2200, par: 540, timeLimit: 960,
    brief: [
      { who: 'imani', text: 'The cliff has come down on the Saltmere road. There is an ambulance on the wrong side of it. I have called everyone.' },
      { who: 'wilk', text: 'I am already here. Load me and I will take it away. Go, go.' },
    ],
    radio: [
      { stage: 1, line: { who: 'pell', text: 'Pell here. My big machine is stuck at the bridge. So. It is you. Get on with it.' } },
    ],
    done: [{ who: 'imani', text: 'Ambulance is through. Ambulance is through! Good. Right. Do not go home.' }],
    tips: [{ stage: 1, tip: 'vee' }],
    objectives: [
      { id: 'l', stage: 1, kind: 'load', prop: 'truck', tonnes: 4, text: 'Load the slip into the truck' },
      { id: 'c', stage: 1, kind: 'level', marker: 'lane', level: 0, tol: 0.22, side: 'below', frac: 0.7, text: 'Clear the lane' },
    ],
    site: {
      id: 'slip', name: 'Saltmere road', seed: 62, biome: 'coast', hour: 19, weather: 'rain', wetness: 0.8, layers: SANDY,
      ground: [road(0, 0, 39, 4), pile(6, 0.5, 2.5, 0.9, 'clay')],
      props: [p('truck', 'truck', -7, 8.5, Q), p('car', 'car', 22, 0, Q), p('sg', 'sign', -16, 4.8, Q), p('lp1', 'lamp', -14, -5.5), p('lp2', 'lamp', 14, -5.5), p('w1', 'wall', -10, -6.5), p('w2', 'wall', -6, -6.5), p('w3', 'wall', -2, -6.5), p('w4', 'wall', 2, -6.5), p('w5', 'wall', 6, -6.5)],
      spawn: { x: -12, z: 0, yaw: Q },
      markers: [rect('lane', 'grade', 6, 0, 2.4, 2, 'Lane', { level: 0 }), rect('bed', 'dump', -8.3, 8.5, 1.15, 2.5, 'Truck bed', { yaw: Q })],
    },
  },
  {
    id: 'cut', chapter: 6, title: 'The Cut', client: 'The people of Saltmere', teaches: 'The long dig', fee: 2800, par: 450, timeLimit: 1200,
    brief: [
      { who: 'imani', text: 'The lagoon is over its bank and rising on the school. It needs a way to the sea. A cut, eighty deep, through the bar.' },
      { who: 'nora', text: 'I dug that line in ninety-one, in the same machine, in the same weather. She knows the way.' },
      { who: 'nora', text: 'Twenty minutes to the top of the tide. Your call how you do it, boss.' },
    ],
    radio: [{ stage: 1, line: { who: 'pell', text: 'I have brought lights, a pump and eleven men. Where do you want us?' } }],
    done: [
      { who: 'imani', text: 'It is running. The level is dropping. Saltmere is going to be fine.' },
      { who: 'pell', text: 'I need groundworks on the new bridge. I would like to hire the best. Name your price.' },
      { who: 'nora', text: 'Thirty years I ran that yard, and I never had a day like this one. Go on, boss. Get her washed. We have work on Monday.' },
    ],
    tips: [{ stage: 1, tip: 'digMove' }],
    objectives: [{ id: 't', stage: 1, kind: 'trench', marker: 'tr', depth: 0.8, text: 'Dig the cut, 0.8\u00a0m' }],
    site: {
      id: 'cut', name: 'Saltmere bar', seed: 63, biome: 'coast', hour: 20, weather: 'rain', wetness: 0.85, layers: [{ soil: 'sand', thickness: 0.3 }, { soil: 'clay', thickness: 99 }],
      ground: [rough(0.06, 9), { type: 'hole', shape: { type: 'circle', x: 0, z: -18.5, r: 6.5 }, depth: 0.9, soft: 2.5 }],
      props: [p('lp1', 'lamp', -6, -6), p('lp2', 'lamp', 6, -6), p('lp3', 'lamp', 7, 6), p('box', 'container', 18, 8), p('truck', 'truck', -16, 10, 0.4), p('car', 'car', -22, 14), p('car2', 'car', 20, 16, 0.5), p('b1', 'barrier', -5, 10), p('b2', 'barrier', 0, 10.5), p('log', 'log', 9, -2, 0.8)],
      spawn: { x: 0, z: -4.5, yaw: 0 },
      markers: [rect('tr', 'dig', 0, -9.3, 0.4, 2.3, 'The cut', { depth: 0.8 })],
    },
  },
  {
    id: 'slipway', chapter: 6, title: 'Low Tide', client: 'Saltmere harbour', teaches: 'Both tools at once', fee: 2400, par: 420, tools: ['breaker', 'forks'],
    brief: [
      { who: 'client', name: 'Harbour master', text: 'The sea has gone back where it lives. It left the old slipway in pieces, except for the piece in the way.' },
      { who: 'nora', text: 'Breaker on the back, forks on the front. Crack the slab, then bring the stone across for the new wall.' },
      { who: 'nora', text: 'No clock on this one, boss. Nobody is drowning. Enjoy it.' },
    ],
    radio: [
      { stage: 1, line: { who: 'dev', text: 'Look at her. Both ends working. I welded half of that, you know.' } },
      { stage: 2, line: { who: 'client', name: 'Harbour master', text: 'Both pallets by the line, please. The stone is heavy. So was the last lot, and look where it went.' } },
    ],
    done: [
      { who: 'client', name: 'Harbour master', text: 'The wall gets a plaque. We put your name on it. We spelled it right, we checked.' },
      { who: 'nora', text: 'I came down to see it. First site I have stood on in two years. Good work looks better in person.' },
    ],
    tips: [{ stage: 1, tip: 'breakMove' }, { stage: 2, tip: 'stabsUp' }, { stage: 2, tip: 'forksIn' }],
    objectives: [
      { id: 'b', stage: 1, kind: 'break', marker: 'slab', depth: 0.16, frac: 0.85, text: 'Break up the slab' },
      { id: 'p', stage: 2, kind: 'place', marker: 'line', props: ['b1', 'b2'], count: 2, text: 'Bring both pallets to the wall' },
    ],
    site: {
      id: 'slipway', name: 'Saltmere slipway', seed: 64, biome: 'coast', hour: 8, weather: 'clear', wetness: 0.3, layers: [{ soil: 'sand', thickness: 0.3 }, { soil: 'clay', thickness: 99 }],
      ground: [road(3, 4, 18, 14, 'gravel', 0.2), road(0, -5, 1.2, 0.9, 'concrete', 0.16)],
      props: [
        p('b1', 'pallet', -3.5, 10), p('b2', 'pallet', 1.5, 10.5), p('w1', 'wall', 17, 9, Q), p('w2', 'wall', 17, 13, Q), p('w3', 'wall', 17, -6, Q), p('box', 'container', -16, -10, Q), p('lamp', 'lamp', -10, 15), p('car', 'car', -14, 18, 0.4), p('brl', 'barrel', -12, -6), p('log', 'log', 9, -14, 0.3), p('shed', 'shed', 20, 20),
      ],
      spawn: { x: 0, z: 0, yaw: 0 },
      markers: [rect('slab', 'dig', 0, -5, 1.1, 0.8, 'Slab', { depth: 0.16 }), rect('line', 'place', 12, 1.5, 2.6, 2.8, 'New wall')],
    },
  },
];

/** Background scene for the title and menus. */
export const MENU_SITE: SiteDef = {
  id: 'menu', name: 'Quill Yard', seed: 7, biome: 'village', hour: 8.8, weather: 'clear', wetness: 0.15, layers: EARTH,
  ground: [rough(0.04, 14), road(0, 0, 20, 16, 'gravel', 0.15), pile(-9, -8, 3.2, 1.7, 'gravel'), pile(-13, -2, 2.6, 1.3, 'topsoil')],
  props: [
    p('shed', 'shed', -11, 9, Q), p('box', 'container', 12, -8, 0.2), p('truck', 'truck', 11, 5, 2.7), p('pal', 'pallet', 5, -9), p('brk', 'bricks', 6.6, -9.2, 0.2), p('brl', 'barrel', -6, 8.5), p('brl2', 'barrel', -6.8, 8.3, 0.4),
    ...cones('c', [-3, 6], [4, 7], [5, -3]), p('pp1', 'pipe', -5, -11), p('pp2', 'pipe', -5, -11.7), ...fence('fn', -22, 17, 18, 'x'), ...fence('fs', -22, -17, 18, 'x'), ...trees('t', [-24, 20], [-10, 22], [8, 21], [25, 12], [27, -14], [-26, -20], [3, -24]), p('house', 'house', -26, 2, Q),
  ],
  spawn: { x: 0, z: 0, yaw: 0.5 }, markers: [],
};

export const SANDBOX_BIOMES: { biome: SiteDef['biome']; name: string; layers: SiteDef['layers']; wetness: number; hour: number; weather: SiteDef['weather'] }[] = [
  { biome: 'village', name: 'Hollin Ferry', layers: EARTH, wetness: 0.2, hour: 11, weather: 'clear' },
  { biome: 'farm', name: 'Abara Farm', layers: EARTH, wetness: 0.55, hour: 8, weather: 'cloudy' },
  { biome: 'suburb', name: 'Larch Close', layers: EARTH, wetness: 0.2, hour: 15, weather: 'clear' },
  { biome: 'quarry', name: 'Gannet Quarry', layers: STONY, wetness: 0.1, hour: 13, weather: 'clear' },
  { biome: 'highway', name: 'Route 9', layers: EARTH, wetness: 0.3, hour: 21, weather: 'cloudy' },
  { biome: 'coast', name: 'Saltmere', layers: SANDY, wetness: 0.4, hour: 18.5, weather: 'clear' },
];
/** Free play: no goals, a bit of everything to dig, lift, load and knock over. */
export function sandboxSite(biome: SiteDef['biome']): SiteDef {
  const b = SANDBOX_BIOMES.find((q) => q.biome === biome) ?? SANDBOX_BIOMES[0];
  return {
    id: `sandbox-${b.biome}`, name: b.name, seed: 90 + SANDBOX_BIOMES.indexOf(b), biome: b.biome, hour: b.hour, weather: b.weather, wetness: b.wetness, layers: b.layers,
    ground: [
      rough(0.08, 9), road(0, 22, 39, 3.2), pile(-12, 8, 4, 2, 'gravel'), pile(-20, 2, 3.5, 1.8, 'sand'), pile(-20, 12, 3.2, 1.5, 'topsoil'),
      { type: 'plateau', shape: { type: 'rect', x: 24, z: -18, hx: 6, hz: 7 }, height: 1.5, soft: 8 }, { type: 'hole', shape: { type: 'circle', x: -20, z: -20, r: 5 }, depth: 1, soft: 4 },
    ],
    props: [
      p('truck', 'truck', 2, 12, 0), p('l1', 'log', 12, 2, 0.2), p('l2', 'log', 13, 4, 0.5), p('b1', 'boulder', 16, 8), p('b2', 'boulder', 18, 7), p('b3', 'boulder', 17, 10), p('k1', 'concrete_block', 10, -6), p('k2', 'concrete_block', 12, -6.2),
      p('pp1', 'pipe', 6, -12), p('pp2', 'pipe', 6, -13), p('brl1', 'barrel', 14, -2), p('brl2', 'barrel', 14.8, -2.3), p('brl3', 'barrel', 14.4, -1.4), p('pal', 'pallet', -6, 16), p('brk', 'bricks', -8, 16), ...cones('c', [-3, -3], [-3, -7], [3, -3], [3, -7]),
      p('car', 'car', 20, 20, Q), p('shed', 'shed', -28, 16), ...trees('t', [-30, -10], [30, 4], [28, 28], [-26, 28], [6, -30]),
    ],
    spawn: { x: 0, z: 0, yaw: 0 }, markers: [],
  };
}
