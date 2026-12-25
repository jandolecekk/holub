/** Flight help between the player and the pigeon. Pure logic, one Helper per flight. */
import { FEET, footing, type Controls, type Flight, type Surroundings } from '../pigeon/flight.ts';
import type { Assist } from './options.ts';

/** Above a roof by less than this after a dive, the pigeon is let down to land. */
const LANDING = 7, ROOM = 3;
/** Same as a wall for stepFlight: a step up of more than 1.6 m. */
const WALL = 1.25, SIDE = 0.4;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export class Helper {
  private height: number | null = null;
  private down = false; private beating = false; private side = 1;

  reset() { this.height = null; this.down = this.beating = false; this.side = 1; }

  /** Call before each step or frame. `land` is the land button held. */
  assist(controls: Controls, f: Flight, world: Surroundings, mode: Assist, land = false): Controls {
    if (f.perched) {
      this.height = null; this.down = false;
      if (land) return { ...controls, climb: 0, flap: false, dive: false };
      return mode === 'full' ? { ...controls, flap: controls.flap || controls.climb > 0.2 } : controls;
    }
    const clearance = f.y - footing(world, f.x, f.z, f.y) - FEET;
    const wanted = land ? this.landing(controls, f, clearance) : mode === 'full' ? this.carry(controls, f, clearance) : controls;
    return mode === 'none' ? wanted : { ...wanted, turn: this.avoid(wanted.turn, f, world, mode === 'full' ? 1.2 : 0.6) };
  }

  private landing({ turn }: Controls, f: Flight, clearance: number): Controls {
    this.height = f.y; this.down = true;
    // Below 6 m stepFlight brakes by itself as long as nobody flaps, dives or climbs.
    return { turn, climb: clearance > 6 ? -0.6 : -0.1, flap: false, dive: false };
  }

  private carry(controls: Controls, f: Flight, clearance: number): Controls {
    const { turn, climb, flap, dive } = controls;
    if (dive || flap || Math.abs(climb) > 0.05) {
      this.height = f.y; this.down = !flap && (dive || climb < 0);
      return { ...controls, flap: flap || (climb > 0 && !dive) };
    }
    if (this.down && clearance < LANDING) { this.height = f.y; return { turn, climb: 0, flap: false, dive: false }; }
    this.down = false;
    this.height = Math.max(this.height ?? f.y, f.y - clearance + ROOM);
    const low = this.height - f.y;
    if (f.speed < 12 || low > 0.8) this.beating = true;
    else if (f.speed > 16 && low < 0.2) this.beating = false;
    // While flapping, zero climb already rises, so a touch of "down" flies level.
    if (this.beating) return { turn, climb: low > 0.3 ? 0 : clamp(low * 0.15, -0.4, -0.01), flap: true, dive: false };
    return { turn, climb: clamp(0.08 + low * 0.15, -0.4, 0.4), flap: false, dive: false };
  }

  /** Feels ahead to both sides and leans towards the open one. The player's own steering always counts more. */
  private avoid(turn: number, f: Flight, world: Surroundings, strength: number): number {
    const reach = Math.max(10, f.speed * (strength > 1 ? 1.9 : 1.3)), danger = (angle: number) => {
      const sin = Math.sin(f.yaw + angle), cos = Math.cos(f.yaw + angle);
      for (let i = 1; i <= 6; i++) {
        const way = (reach * i) / 6;
        if (world.surface(f.x + sin * way, f.z - cos * way, f.y) > f.y + WALL) return 1 - (i - 1) / 6;
      }
      return 0;
    };
    const ahead = danger(0), left = danger(-SIDE), right = danger(SIDE);
    if (Math.abs(left - right) > 0.1) this.side = left > right ? 1 : -1;
    else if (ahead === 0) return turn;
    if (Math.abs(turn) > 0.2) this.side = Math.sign(turn);
    const push = ahead * this.side + (left - right) * 0.5;
    // Sharp keys may ask for more than 1.
    return clamp(turn + push * strength * Math.max(0, 1 - Math.abs(turn) * 0.7), -1.25, 1.25);
  }
}
