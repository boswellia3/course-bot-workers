// Reads external media/data directory paths from data/sources.json (or environment overrides).
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
let cache=null;
function load(){
  if(cache)return cache;
  const p=join(ROOT,'data','sources.json');
  cache=existsSync(p)?JSON.parse(readFileSync(p,'utf8')):{};
  return cache;
}
export const examWorkDir=()=>process.env.BOT_EXAM_WORK||load().examWork||'';
export const mediaDataDir=()=>process.env.BOT_MEDIA_DATA||load().mediaData||'';
export const EXAM_WORK=examWorkDir();
export const MEDIA_DATA=mediaDataDir();
