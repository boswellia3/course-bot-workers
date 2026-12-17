// Public sample stub: replace with your own curated course intro texts.
// Shape: { "<baseKey>": "<short intro text>", ... }
export const CURATED_BRIEFS = {};

export function curatedBriefFor(baseKey) {
  return CURATED_BRIEFS[baseKey] || null;
}
