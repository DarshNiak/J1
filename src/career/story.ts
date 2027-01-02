import type { CastId, ChapterDef } from './types';

/** Working title. Change it here and every screen follows. index.html's <title> is set from it at start. */
export const TITLE = 'Backhoe Simulator';
export const STUDIO = 'RTE';
export const STUDIO_LONG = 'Roof Top Entertainment';

export const CAST: Record<CastId, { name: string; role: string; tape: string }> = {
  nora: { name: 'Nora Quill', role: 'Quill Groundworks', tape: '#f2b705' },
  wilk: { name: 'Tomasz Wilk', role: 'Tipper driver', tape: '#4fa3d1' },
  imani: { name: 'Imani Osei', role: 'County engineer', tape: '#7d5ab0' },
  dev: { name: 'Dev Rastogi', role: 'Mechanic', tape: '#6fbf73' },
  pell: { name: 'Grant Pell', role: 'Pell Civil', tape: '#d0463b' },
  client: { name: 'Client', role: 'On site', tape: '#b8578a' },
};

export const CHAPTERS: ChapterDef[] = [
  { n: 1, name: 'Old Biscuit', place: 'Hollin Ferry', biome: 'village',
    intro: 'Nora Quill dug half the drains in this valley. Her hip is finished and her backhoe nearly is. Both are now your problem.' },
  { n: 2, name: 'Wet Ground', place: 'Abara Farm', biome: 'farm',
    intro: 'Farm work pays late but it pays. The yard lease comes up in autumn and Grant Pell has already been round with a tape measure.' },
  { n: 3, name: 'What Lies Under', place: 'Larch Close', biome: 'suburb',
    intro: 'Forty houses, and under every lawn a cable somebody forgot to draw. Imani Osei is watching this one.',
    licence: { id: 'services', name: 'Buried Services Ticket', price: 250, why: 'Lets you dig where there are cables and pipes.' } },
  { n: 4, name: 'Stone', place: 'Gannet Quarry', biome: 'quarry',
    intro: 'The quarry does not care how you feel. It pays by the tonne, and the lease money is nearly there.',
    licence: { id: 'quarry', name: 'Quarry Ticket', price: 400, why: 'Lets you work on haul roads and benches.' } },
  { n: 5, name: 'Night Shift', place: 'Route 9', biome: 'highway',
    intro: 'Pell Civil walked off the Route 9 contract. Somebody has to put the road back before the morning traffic.',
    licence: { id: 'street', name: 'Street Works Ticket', price: 650, why: 'Lets you open and close a public road.' } },
  { n: 6, name: 'The Cut', place: 'Saltmere', biome: 'coast',
    intro: 'A spring tide, an onshore gale and one road out of Saltmere. The county is calling everyone with a machine.',
    licence: { id: 'emergency', name: 'Emergency Works Ticket', price: 900, why: 'Puts your firm on the county call-out list.' } },
];
