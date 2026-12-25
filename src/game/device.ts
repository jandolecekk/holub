/** A first guess about the player's device, before a single frame is drawn. */
interface Hints { hardwareConcurrency?: number; deviceMemory?: number }

export const onTouch = (): boolean => typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Phones, tablets and small computers. Safari and Firefox do not tell the memory, so there the processors have to do. */
export const isWeak = ({ hardwareConcurrency = 8, deviceMemory = 8 }: Hints, touch: boolean): boolean => touch || hardwareConcurrency <= 4 || deviceMemory <= 4;

/** Always false outside a browser. */
export const weakDevice = (): boolean => typeof matchMedia === 'function' && isWeak(navigator as Hints, onTouch());
