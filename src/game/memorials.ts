/**
 * The map data lists real memorials among the statues: victims, executions, a school shooting.
 * They never score, and their names never reach the newspaper.
 */
const SOLEMN = /oběť|obět|poprav|vražd|střelb|památce|památník|pomník|padlý|neznám|holocaust|horákov|havla|válk/i;

export const isMemorial = (name: string | null): boolean => name !== null && SOLEMN.test(name);
