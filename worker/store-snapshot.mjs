// Worker shim for features/courses/store.mjs: re-exports helpers and replaces loadStore
// to hydrate the prebuilt snapshot (/bundle/snapshot/store.json) instead of reading raw data at startup.
import {readFileSync} from 'node:fs';
import {decode} from './snapshot.mjs';
import {hydrateUnitRates} from './unit-rate-shards.mjs';
export {normalize,baseTitle,sectionCode,safeUrl,factState} from '../features/courses/store.mjs';
let cached=null;
export function loadStore(){return cached||=hydrateUnitRates(decode(readFileSync('/bundle/snapshot/store.json','utf8')),path=>readFileSync(path,'utf8'))}
