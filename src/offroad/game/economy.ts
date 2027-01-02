/** Prices and fittings. Numbers fitted here change the VehicleSpec that physics gets. */
import type { VehicleSpec } from '../contracts';
import { VEHICLES } from '../vehicles';
import { START, type Truck } from './save';

export const FUEL_PRICE = 1.6, TOW_FEE = 80, RIGHT_FEE = 30, RELOAD_FEE = 20;
export type TyreId = 'road' | 'all' | 'mud';
export const TYRES: { id: TyreId; name: string; what: string; price: number }[] = [
  { id: 'road', name: 'Road tyres', what: 'Best on tarmac and gravel. Hopeless in mud', price: 140 }, { id: 'all', name: 'All terrain', what: 'Good enough everywhere', price: 0 }, { id: 'mud', name: 'Mud tyres', what: 'Dig out and keep pulling. Slide more on the road', price: 380 },
];
export type UpId = 'snorkel' | 'winch' | 'engine' | 'tank';
export const UPS: { id: UpId; name: string; what: string; price: number }[] = [
  { id: 'snorkel', name: 'Snorkel', what: 'Breathes 35 cm higher in deep water', price: 360 }, { id: 'winch', name: 'Long winch', what: '10 m more cable, a quarter more pull', price: 320 },
  { id: 'engine', name: 'Turbo kit', what: '15% more power, and thirstier', price: 540 }, { id: 'tank', name: 'Long range tank', what: 'Holds half as much again', price: 180 },
];
/** Heavier trucks take bigger parts. */
export const priceOf = (truck: string, base: number) => Math.round(base * (START[truck].spec === 'moose' ? 1.5 : 1) / 10) * 10;
export function specOf(id: string, t: Truck): VehicleSpec {
  const b = VEHICLES[START[id].spec], has = (u: UpId) => t.ups.includes(u), long = has('winch'), eng = has('engine') ? 1.15 : 1;
  const tyre = t.tyres === 'all' ? b.tyre : t.tyres === 'road' ? { grip: b.tyre.grip * 1.08, mud: 0.12 } : { grip: b.tyre.grip * 0.92, mud: 1 };
  return { ...b, name: id === 'osei' ? 'County Pike' : b.name, tyre, intake: b.intake + (has('snorkel') ? 0.35 : 0), tank: b.tank * (has('tank') ? 1.5 : 1), burn: b.burn * eng, engine: { ...b.engine, power: b.engine.power * eng, torque: b.engine.torque * eng }, winch: { ...b.winch, length: b.winch.length + (long ? 10 : 0), pull: b.winch.pull * (long ? 1.25 : 1) } };
}
export const repairCost = (id: string, damage: number) => Math.ceil(damage * (START[id].spec === 'moose' ? 900 : 420) / 5) * 5;
/** Litres a player can take on: full if they can pay, else what the cash buys. Never leaves someone dry: the first fifth of a tank is on the house when broke. */
export function fill(cash: number, fuel: number, tank: number): { litres: number; cost: number } {
  const floor = Math.max(15, tank * 0.2), want = Math.max(0, tank - fuel), can = Math.min(want, cash / FUEL_PRICE); if (can < want && fuel + can < floor) return { litres: Math.min(want, floor - fuel), cost: Math.floor(Math.min(cash, can * FUEL_PRICE)) };
  return { litres: can, cost: Math.min(cash, Math.ceil(can * FUEL_PRICE)) };
}
/** Litres for this many metres of bad road in low range, with enough over for a wrong turn and some digging. Measured: about 5 l per 100 m for a laden Moose, half a litre for a Pike. */
export const fuelFor = (spec: VehicleSpec, metres: number) => Math.min(spec.tank, Math.ceil(10 + metres * (spec.class === 'scout' ? 0.008 * spec.burn / 26 : 0.09 * spec.burn / 62)));
