/** Complete official context is bounded, never truncated to fit a model request. */
export const ATLAS_OUTCOME_TEXT_MAX = 6000;
export const ATLAS_SOURCE_CONTEXT_MAX = 12000;
export const ATLAS_CURRICULUM_PAYLOAD_MAX = 300000;
// Leave five of the provider's 1000 enum values for factual-review option labels.
export const ATLAS_CURRICULUM_OUTCOME_IDS_MAX = 995;

/** OpenAI strict-schema limits; reject a wider scope instead of dropping IDs. */
export function atlasCurriculumOutcomeIds(outcomes: { id: string }[]): string[] | null {
  const ids = [...new Set(outcomes.map(outcome => outcome.id))];
  if (!ids.length || ids.length > ATLAS_CURRICULUM_OUTCOME_IDS_MAX || ids.some(id => typeof id !== 'string' || !id)) return null;
  if (ids.length > 250 && ids.reduce((total, id) => total + id.length, 0) > 15000) return null;
  return ids;
}

export function atlasCurriculumPayload(scope: { schoolYear: string; grades: unknown[]; topics: unknown[] }) {
  return { schoolYear: scope.schoolYear, grades: scope.grades, topics: scope.topics };
}

export function withinAtlasCurriculumPayloadLimit(scope: Parameters<typeof atlasCurriculumPayload>[0]): boolean {
  try { return JSON.stringify(atlasCurriculumPayload(scope)).length <= ATLAS_CURRICULUM_PAYLOAD_MAX; }
  catch { return false; }
}
