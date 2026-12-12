import { atlasCurriculumOutcomeIds } from './atlas-ai.curriculum-limits';

const ids = (count: number, width: number) => Array.from({ length: count }, (_, index) => ({ id: String(index).padStart(4, '0') + 'x'.repeat(width - 4) }));

describe('Atlas strict decision schema limits', () => {
  it('deduplicates exact IDs without mapping codes or silently dropping values', () => {
    expect(atlasCurriculumOutcomeIds([{ id: 'server:0' }, { id: 'server:0' }, { id: 'server:1' }])).toEqual(['server:0', 'server:1']);
    expect(atlasCurriculumOutcomeIds([])).toBeNull();
  });
  it('reserves five enum values for factual-review option labels', () => {
    expect(atlasCurriculumOutcomeIds(ids(995, 4))).toHaveLength(995);
    expect(atlasCurriculumOutcomeIds(ids(996, 4))).toBeNull();
  });
  it('enforces the 15000-character cap when there are more than 250 enum values', () => {
    expect(atlasCurriculumOutcomeIds(ids(250, 61))).toHaveLength(250);
    expect(atlasCurriculumOutcomeIds(ids(251, 61))).toBeNull();
    expect(atlasCurriculumOutcomeIds(ids(251, 59))).toHaveLength(251);
  });
});
