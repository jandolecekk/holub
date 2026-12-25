/** Follows the system setting live: true means no shake, no tilt, no zoom and no wind streaks. */
const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const motion = { reduced: query?.matches ?? false };
query?.addEventListener('change', () => { motion.reduced = query.matches; });
