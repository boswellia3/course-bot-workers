// Short stable hash used for pseudonymous user IDs and texts in logs and D1: sha256, first 16 hex characters.
// Every caller should use this helper so per-user history stays consistent across tables.
import {createHash} from 'node:crypto';

export const hash16=v=>createHash('sha256').update(String(v)).digest('hex').slice(0,16);
