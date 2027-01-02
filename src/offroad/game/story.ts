/** Words and missions. Same county as the backhoe game, one valley upstream of Hollin Ferry, the winter after the tide. */
import type { PropKind } from '../../contracts';

/** Working title; docs/OFFROAD-STORY.md has the three candidates. */
export const OFF_TITLE = 'Hollin Valley';
export type Who = 'nora' | 'dev' | 'wilk' | 'imani' | 'kola' | 'greta';
export const PEOPLE: Record<Who, { name: string; role: string; tape: string }> = {
  nora: { name: 'Nora Quill', role: 'Quill Haulage', tape: '#f2b705' }, dev: { name: 'Dev Rastogi', role: 'Mechanic', tape: '#6fbf73' },
  wilk: { name: 'Tomasz Wilk', role: 'Road depot', tape: '#4fa3d1' }, imani: { name: 'Imani Osei', role: 'County engineer', tape: '#a07fd0' },
  kola: { name: 'Kola Abara', role: 'High Farm', tape: '#e08a4a' }, greta: { name: 'Greta Lund', role: 'Sawmill', tape: '#d66a8f' },
};
export interface Say { who: Who; text: string }
export type Spot = string | { x: number; z: number; r: number; name: string };
export interface Cargo { kind: PropKind; n: number; name: string; from: string; to: string }
export type Step = { text: string; say?: Say[] } & (
  | { do: 'reach'; at: Spot; tell?: string } | { do: 'scout'; tower: string } | { do: 'enter'; vehicle: string } | { do: 'haul' }
  | { do: 'free'; vehicle: string; from: { x: number; z: number; r: number } } | { do: 'bring'; vehicle: string; to: string }
);
export interface Mission { id: string; title: string; who: Who; teaches: string; pay: number; truck?: string; cargo?: Cargo; weather?: 'clear' | 'cloudy' | 'rain' | 'fog'; brief: Say[]; done: Say[]; steps: Step[]; delivery?: boolean }

const at = (x: number, z: number, r: number, name: string): Spot => ({ x, z, r, name });
export const MISSIONS: Mission[] = [
  { id: 'first', title: 'First Gear', who: 'nora', teaches: 'Driving, fuel and the map', pay: 120,
    brief: [{ who: 'nora', text: 'The river took the valley bridge, so now everything up here crosses the hard way. The county asked for a driver. I gave them you.' }, { who: 'nora', text: 'That is the Pike. Small, light, older than your licence. Take her along the road and say hello to Wilk.' }],
    steps: [{ do: 'reach', at: 'depot', text: 'Drive to the Road depot', say: [{ who: 'wilk', text: 'So the new driver has a small truck and clean boots. We will fix both. Fill up at the far end, the valley has one pump.' }] },
      { do: 'reach', at: 'fuel', text: 'Drive on to the Fuel stop', say: [{ who: 'nora', text: 'Slow wheels use less and grip more. Nobody up there is timing you.' }] }],
    done: [{ who: 'nora', text: 'You found third gear and brought back both mirrors. That is better than my first day.' }] },
  { id: 'look', title: 'Look First', who: 'imani', teaches: 'Low range and scouting', pay: 160,
    brief: [{ who: 'imani', text: 'My maps show a bridge, which tells you how old they are. Get up the West tower and tell me what is really there.' }, { who: 'nora', text: 'Low range for the climb. It is slower. That is the point of it.' }],
    steps: [{ do: 'reach', at: at(-138, -124, 14, 'Tower Track'), text: 'Take Mill Road to Tower Track', say: [{ who: 'nora', text: 'Brown and shiny ahead is mud. This bit is shallow. Hold a steady foot and keep the wheels straight.' }] },
      { do: 'scout', tower: 'tower-west', text: 'Scout from the West tower' }],
    done: [{ who: 'imani', text: 'Two fords, one causeway, no bridge. Good. I can draw that. Remember it: birches stand on firm ground, dead trees stand in bog.' }] },
  { id: 'sump', title: 'The Sump', who: 'dev', teaches: 'Deep mud and the winch', pay: 260,
    brief: [{ who: 'dev', text: 'Good news: we own a six wheeler, the Moose. Bad news: the last driver took a short cut through the Sump and walked home.' }, { who: 'dev', text: 'Park the Pike on the firm side, climb into the Moose and winch her out. Hook a big tree, reel in, and help with a little throttle.' }],
    steps: [{ do: 'reach', at: at(-36, -82, 14, 'Firm ground by the Sump'), text: 'Take Sump Cut and stop before the bog', say: [{ who: 'dev', text: 'Stop there. See the dead trees? One stuck truck is a story. Two is a habit.' }] },
      { do: 'enter', vehicle: 'moose', text: 'Keep to the firm edge and climb into the Moose', say: [{ who: 'dev', text: 'All wheel drive, diff lock, low range. Then the winch. The tree does the work, not the engine.' }] },
      { do: 'free', vehicle: 'moose', from: { x: 2, z: -68, r: 30 }, text: 'Get the Moose out of the Sump', say: [{ who: 'dev', text: 'Listen to that. Ugly as a shed and she started first time.' }] },
      { do: 'bring', vehicle: 'moose', to: 'garage', text: 'Bring the Moose back to the Yard' }],
    done: [{ who: 'dev', text: 'She is yours now, mud included. I will send the Pike home after you.' }, { who: 'nora', text: 'I paid four hundred dollars for that truck. Do not tell him.' }] },
  { id: 'mast', title: 'Strapped Down', who: 'wilk', teaches: 'Loading and carrying cargo', pay: 280, truck: 'moose', cargo: { kind: 'pallet', n: 2, name: 'Radio mast parts', from: 'depot', to: 'tower-east' },
    brief: [{ who: 'wilk', text: 'Two pallets for the East tower. A radio mast, so Nora can reach you everywhere. I am sorry about that.' }, { who: 'wilk', text: 'Stop beside a pallet and load it. With weight on the bed she grips better, leans more and stops later.' }],
    steps: [{ do: 'haul', text: 'Take the mast parts to the East tower' }, { do: 'scout', tower: 'tower-east', text: 'Scout from the East tower' }],
    done: [{ who: 'nora', text: 'Testing. I can hear you chewing. This changes everything.' }] },
  { id: 'ford', title: 'Stone Ford', who: 'greta', teaches: 'Crossing water on the right line', pay: 300,
    brief: [{ who: 'greta', text: 'Sawmill here. We have timber and no bridge. You have no bridge and want timber. Come and see us.' }, { who: 'imani', text: 'The road runs straight into the deep part. The gravel bar starts to the right of it and bends back. Pale water is shallow water.' }],
    steps: [{ do: 'reach', at: at(-93, 14, 13, 'Stone Ford'), text: 'Drive down Mill Road to the Stone Ford', say: [{ who: 'imani', text: 'Look before you get wet. Keep to the right of the road, follow the pale water, then turn back to it.' }] },
      { do: 'reach', at: at(-93, 88, 14, 'Far bank'), text: 'Cross on the gravel bar', say: [{ who: 'nora', text: 'Dry feet. If you ever see the bonnet go under, lift off before the engine drinks it.' }] },
      { do: 'reach', at: 'sawmill', text: 'Carry on to the Sawmill' }],
    done: [{ who: 'greta', text: 'First truck since November. I had swept the yard twice, in case.' }] },
  { id: 'feed', title: 'Winter Feed', who: 'kola', teaches: 'Choosing a route with a load', pay: 420, truck: 'moose', cargo: { kind: 'pallet', n: 2, name: 'Cattle feed', from: 'depot', to: 'farm' },
    brief: [{ who: 'kola', text: 'Kola Abara, High Farm. The herd is up here for the winter and the feed is at the depot with Wilk, who does not eat hay.' }, { who: 'kola', text: 'Meadow Line is quick and soft. Farm Lane goes round by the Sawmill. My cows take the lane. They are not stupid.' }],
    steps: [{ do: 'haul', text: 'Take the cattle feed to High Farm' }],
    done: [{ who: 'kola', text: 'They heard you before I did. You have forty new friends and they all want to lick the truck.' }] },
  { id: 'top', title: 'Larch Top', who: 'imani', teaches: 'Steep ground', pay: 340,
    brief: [{ who: 'imani', text: 'I need one clear look at the whole river before I choose where the new bridge goes. Larch Top has the view.' }, { who: 'nora', text: 'Larch Climb winds up from the Back Road. The Nose goes straight up from the Deep Ford. If you slide, steer downhill. Never sideways.' }],
    steps: [{ do: 'scout', tower: 'tower-top', text: 'Climb Larch Top and scout' }],
    done: [{ who: 'imani', text: 'There. By the survey camp, where the banks are high. Sixty years from now somebody will moan about that bridge. Lovely.' }] },
  { id: 'osei', title: 'The County Pike', who: 'imani', teaches: 'Rescuing another truck', pay: 400,
    brief: [{ who: 'imani', text: 'I have a confession. My own Pike is in the bog on the Back Road. I measured the depth with it, by accident.' }, { who: 'dev', text: 'Hook your winch to her from firm ground and reel in. Or climb in and winch her off a tree. She does not mind how she is rescued.' }],
    steps: [{ do: 'free', vehicle: 'osei', from: { x: 30, z: 273, r: 27 }, text: 'Get the County Pike out of the bog', say: [{ who: 'imani', text: 'Thank you. The report will say "ground conditions as expected".' }] }, { do: 'reach', at: 'camp', text: 'Meet Imani at the Survey camp' }],
    done: [{ who: 'imani', text: 'Two hundred and ten millimetres of mud on the seat. I am writing that down too.' }] },
  { id: 'beams', title: 'Timber for the Bridge', who: 'greta', teaches: 'Everything at once', pay: 750, truck: 'moose', weather: 'cloudy', cargo: { kind: 'pallet', n: 4, name: 'Bridge timber', from: 'sawmill', to: 'camp' },
    brief: [{ who: 'greta', text: 'Four packs of larch, cut from Larch Top, for a bridge you can see from Larch Top. I like a job that stays in the family.' }, { who: 'nora', text: 'Two trips. The Back Road is soft, the hill is steep, the Causeway is long. You know the valley now. I will not say which.' }],
    steps: [{ do: 'haul', text: 'Take the bridge timber to the Survey camp' }],
    done: [{ who: 'imani', text: 'That is the last of it. The crew starts on Monday. Until then the county has one bridge, and it is you.' }, { who: 'nora', text: 'I told them a driver. I should have charged them for more.' }] },
];
/** Repeat work once the Moose has carried her first load. */
const LOADS: { from: string; to: string; kind: PropKind; name: string; who: Who; note: string }[] = [
  { from: 'depot', to: 'farm', kind: 'pallet', name: 'Cattle feed', who: 'kola', note: 'Still eating. Who knew.' },
  { from: 'sawmill', to: 'depot', kind: 'pallet', name: 'Sawn larch', who: 'greta', note: 'Wilk pays me when it lands, so please land it.' },
  { from: 'depot', to: 'camp', kind: 'barrel', name: 'Generator fuel', who: 'imani', note: 'Drums. They roll if you let them.' },
  { from: 'sawmill', to: 'camp', kind: 'pallet', name: 'Bridge decking', who: 'greta', note: 'Numbered planks. Keep them in order.' },
  { from: 'depot', to: 'sawmill', kind: 'bricks', name: 'Kiln bricks', who: 'greta', note: 'Heavy and boring, like the kiln.' },
  { from: 'sawmill', to: 'farm', kind: 'pallet', name: 'Fence posts', who: 'kola', note: 'The cows leaned on the last ones.' },
  { from: 'depot', to: 'tower-west', kind: 'barrel', name: 'Lookout paint', who: 'imani', note: 'Two drums of county green.' },
];
export const delivery = (i: number, dist: number): Mission => {
  const l = LOADS[i % LOADS.length], n = l.kind === 'bricks' ? 1 : 2;
  return { id: `run-${i}`, title: l.name, who: l.who, teaches: 'Delivery', pay: Math.round((90 + dist * 0.42) / 10) * 10, truck: 'moose', delivery: true, cargo: { kind: l.kind, n, name: l.name, from: l.from, to: l.to }, brief: [{ who: l.who, text: l.note }], done: [{ who: l.who, text: 'Got it. Thank you, drive safe.' }], steps: [{ do: 'haul', text: l.name }] };
};
export const RUNS = LOADS.length;
/** What the radio says when the truck stops getting anywhere. Worked through in order, skipping what is already done. */
export const STUCK = {
  ease: 'Wheels spinning, truck not. Ease off: a slow wheel grips, a fast one digs.', awd: 'Turn on all wheel drive.', low: 'Use low range. Slow and strong beats fast here.', lock: 'Lock the diff so both sides pull.',
  back: 'Try going back the way you came. That ground already held you once.', winch: (what: string) => `Use the winch: there is ${what} in reach.`, tow: 'Nothing to hook here. Pause and call for recovery. It costs a little, never the day.',
};
