/** Where the menu happens: beside the Old Town bridge tower, looking down Charles Bridge into the sun. */
const RAD = Math.PI / 180;
export const HEADING = -82 * RAD;
/** Top of the ledge under the pigeon's feet. */
export const HOME = { x: 4.6, y: 28.6, z: 22.6 } as const;
/** The axis of Charles Bridge, measured in the height grid, for the first glide. */
const BRIDGE = { x: -40, z: 28.6, yaw: Math.atan2(-200, 40) } as const;
/** Take-off crosses towards the bridge first. */
export const TAKE_OFF = -86 * RAD;

const forward = { x: Math.sin(HEADING), z: -Math.cos(HEADING) }, right = { x: Math.cos(HEADING), z: Math.sin(HEADING) };
/** From stage directions to city metres: right, up and ahead as seen by the menu camera. */
export const onStage = (r: number, up: number, ahead: number) =>
  ({ x: HOME.x + right.x * r + forward.x * ahead, y: HOME.y + up, z: HOME.z + right.z * r + forward.z * ahead });

/** Steers a first flight gently onto the bridge and along it, -1 to 1. */
export function alongBridge(x: number, z: number, yaw: number): number {
  const ahead = { x: Math.sin(BRIDGE.yaw), z: -Math.cos(BRIDGE.yaw) };
  // Positive means the pigeon is to the right of the axis.
  const aside = -(x - BRIDGE.x) * ahead.z + (z - BRIDGE.z) * ahead.x;
  const wanted = BRIDGE.yaw - Math.atan(aside / 28), off = Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw));
  return Math.min(0.6, Math.max(-0.6, off * 1.6));
}
/** The far end of the bridge, where the guiding stops. */
export const bridgeEnds = (x: number) => x < -250;
