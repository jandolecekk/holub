/** Measures every sound of the game without playing it. Call checkSounds() in a browser. */
import { alarm } from '../src/audio/instruments.ts';
import { blow, buildMachine, strike, type Machine, type Mix } from '../src/audio/machine.ts';
import { SHOTS, type ShotName } from '../src/audio/shots.ts';

export interface Loudness { peak: number; rms: number; seconds: number; clipped: number; silent: boolean }

const MIX: Mix = { volume: 1, muted: false, muteHidden: true, music: 1, city: 1, pigeon: 1, voices: 1 };
/** Every sound waits a second: a limiter needs a moment after it is made, and in the game it has long had it. */
const RATE = 44100, START = 1;
/** Seconds before a bed has faded in. */
const SETTLED = 2;

/** `seconds` is when the last audible sample ends, counted from the start of the sound; `rms` covers just that part. */
async function render(length: number, from: number, set: (machine: Machine) => void): Promise<Loudness> {
  const context = new OfflineAudioContext(1, Math.ceil(RATE * length), RATE);
  set(buildMachine(context, MIX));
  const data = (await context.startRendering()).getChannelData(0), first = Math.floor(from * RATE);
  let peak = 0, sum = 0, last = first, clipped = 0;
  for (let i = first; i < data.length; i++) {
    const size = Math.abs(data[i]);
    if (size > peak) peak = size;
    if (size >= 1) clipped++;
    if (size > 0.001) last = i + 1;
    sum += size * size;
  }
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return { peak: round(peak), rms: round(Math.sqrt(sum / Math.max(1, last - first))), seconds: round((last - first) / RATE), clipped, silent: peak < 0.005 };
}

const ride = (machine: Machine, seconds: number) => { machine.rails.roll(0, seconds); for (let at = 0.3; at < seconds; at++) strike(machine, 'joint', at); };
const talk = (machine: Machine, seconds: number) => { machine.crowd.set(1); machine.crowd.fill(seconds); };

export async function checkSounds(): Promise<Record<string, Loudness>> {
  const found: Record<string, Loudness> = {};
  for (const name of Object.keys(SHOTS) as ShotName[]) found[name] = await render(7.5, START, (machine) => strike(machine, name, START));
  for (const kind of [0, 1, 2]) found[`alarm ${kind + 1}`] = await render(5, START, (machine) => alarm(machine.far.city, START, 1, kind));
  found.rain = await render(8, SETTLED, (machine) => machine.rain.set(true));
  found.crowd = await render(8, SETTLED, (machine) => talk(machine, 8));
  found.ride = await render(8, SETTLED, (machine) => ride(machine, 8));
  found.wind = await render(6, SETTLED, (machine) => blow(machine, 0, 1, 0, false));
  found.organ = await render(8, 0, ({ organ }) => { organ.begin(); organ.fill(8); });
  found['loud mix'] = await render(8, 0, (machine) => {
    machine.rain.set(true); talk(machine, 8); ride(machine, 8); blow(machine, 0, 1, 1, false);
    machine.organ.begin(); machine.organ.fill(8);
    for (const at of [1, 3.5]) for (const name of ['splat', 'nine', 'car', 'tram', 'flock', 'umbrellas', 'wedding', 'thunder', 'tramBell', 'wing', 'delivered'] as const) strike(machine, name, at);
  });
  return found;
}
