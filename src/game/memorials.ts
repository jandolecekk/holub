/**
 * The map data lists real memorials among the statues: victims, executions, a school shooting.
 * The burnt reformer Jan Hus, the crucifix, the Pieta and Rabbi Löw are left alone as well.
 * They never score, and their names never reach the newspaper.
 */
const SOLEMN = /oběť|obět|poprav|vražd|střelb|památce|památník|pomník|padlý|neznám|holocaust|horákov|havla|válk|jan hus|jana husa|pieta|kalvári|rabbi/i;

export const isMemorial = (name: string | null): boolean => name !== null && SOLEMN.test(name);
