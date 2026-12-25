/**
 * The map data lists real memorials among the statues: victims, executions, a school shooting.
 * The burnt reformer Jan Hus, the crucifix, the Pieta and Rabbi Löw are left alone as well.
 * They never score, and their names never reach the newspaper.
 */
const SOLEMN = /oběť|obět|poprav|vražd|střelb|památce|památník|pomník|padlý|neznám|holocaust|horákov|havla|válk|jan hus|jana husa|pieta|kalvári|rabbi/i;

export interface Memorial {
  /** Node in OpenStreetMap, to find it again when the data is rebuilt. */
  osm: number;
  /** Where public/data/map.json has it, metres x and z. */
  at: readonly [x: number, z: number];
  name: string | null;
  why: string;
  /** Up to how many metres away nothing funny happens. Without it the same as at every quiet place. */
  reach?: number;
}

/** Those the name does not give away: most have none in the map. Found by reading all their tags, so a rebuild of the data needs another look. */
export const MEMORIALS: readonly Memorial[] = [
  { osm: 13470921462, at: [692.4, 17], name: null, why: 'victims of wars, in the Karolinum' },
  { osm: 14084917429, at: [-621.5, 357.3], name: null, why: 'Sokol members killed in the Second World War' },
  { osm: 14085193916, at: [-815, -491.6], name: null, why: 'victims of the Second World War, at the Castle' },
  { osm: 4964836095, at: [-1026.7, -747.6], name: null, why: 'fallen soldiers of the Red Army' },
  { osm: 3828163305, at: [650.1, -168.7], name: 'Václav Budovec z Budova', why: 'executed on 21 June 1621' },
  { osm: 3931680066, at: [-528.1, -604.3], name: 'Karel Hašler', why: 'song writer killed in the Mauthausen concentration camp in 1941', reach: 8 },
  { osm: 13470922135, at: [9.6, 341.6], name: null, why: 'a memorial whose reason the map does not tell, wings on a pole', reach: 8 },
  // Below Charles Bridge: a wider circle would silence the bridge above.
  { osm: 3650765701, at: [-393, -38.6], name: null, why: 'firefighters killed on 11 September 2001', reach: 8 },
  // The same figures as those spared by name, without a name in the map. No quiet place around those either.
  { osm: 14084592494, at: [674, 20.2], name: null, why: 'Jan Hus, in the Karolinum', reach: 3 },
  { osm: 14083628243, at: [781.6, -649.5], name: null, why: 'the crucifixion, in the Convent of St Agnes', reach: 3 },
  { osm: 14084530492, at: [887.9, 628.9], name: null, why: 'Václav Havel, in the Lucerna', reach: 3 },
];

/** Closer than this it is the statue itself; the nearest other one stands 2.7 m away. */
const SAME = 1.5;

/** Told by name or by place. */
export const isMemorial = (name: string | null, x = NaN, z = NaN): boolean =>
  (name !== null && (SOLEMN.test(name) || MEMORIALS.some((m) => m.name === name))) || MEMORIALS.some(({ at }) => Math.hypot(x - at[0], z - at[1]) < SAME);

/** Is a memorial from the list so close that nothing funny may happen here? */
export const nearMemorial = (x: number, z: number, usual: number): boolean =>
  MEMORIALS.some(({ at, reach = Infinity }) => Math.hypot(x - at[0], z - at[1]) < Math.min(usual, reach));
