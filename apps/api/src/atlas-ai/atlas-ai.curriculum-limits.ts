/** Complete official context is bounded, never truncated to fit a model request. */
export const ATLAS_OUTCOME_TEXT_MAX = 6000;
export const ATLAS_SOURCE_CONTEXT_MAX = 12000;
export const ATLAS_CURRICULUM_PAYLOAD_MAX = 300000;

export function atlasCurriculumPayload(scope: { schoolYear: string; grades: unknown[]; topics: unknown[] }) {
  return { schoolYear: scope.schoolYear, grades: scope.grades, topics: scope.topics };
}

export function withinAtlasCurriculumPayloadLimit(scope: Parameters<typeof atlasCurriculumPayload>[0]): boolean {
  try { return JSON.stringify(atlasCurriculumPayload(scope)).length <= ATLAS_CURRICULUM_PAYLOAD_MAX; }
  catch { return false; }
}
