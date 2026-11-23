export interface TeachingGrade { _id: string; level: number; label?: string; isActive?: boolean }
export interface TeachingSubject {
  _id: string; name: string; gradeLevel: number; isActive?: boolean;
  gradeId?: string | { _id: string } | null;
}
export interface TeachingAssignment { _id: string; gradeId: TeachingGrade; subjectId: TeachingSubject }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const mongoId = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const level = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12;

export function isTeachingGrade(value: unknown): value is TeachingGrade {
  return record(value) && mongoId(value._id) && level(value.level) && value.isActive !== false;
}
export function isTeachingSubject(value: unknown): value is TeachingSubject {
  return record(value) && mongoId(value._id) && typeof value.name === 'string' && !!value.name.trim()
    && level(value.gradeLevel) && value.isActive !== false;
}
export function teachingSubjectMatches(grade: unknown, subject: unknown): boolean {
  if (!isTeachingGrade(grade) || !isTeachingSubject(subject) || grade.level !== subject.gradeLevel) return false;
  if (subject.gradeId == null) return true;
  const boundId = typeof subject.gradeId === 'string' ? subject.gradeId : subject.gradeId?._id;
  return mongoId(boundId) && boundId.toLowerCase() === grade._id.toLowerCase();
}

/** Missing populated documents and foreign class bindings are never selectable. */
export function parseTeachingAssignments(value: unknown): { assignments: TeachingAssignment[]; skipped: number } {
  if (!Array.isArray(value)) throw new Error('Ders atamaları beklenen biçimde alınamadı. Yeniden deneyin.');
  const assignments: TeachingAssignment[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!record(item) || !mongoId(item._id) || !isTeachingGrade(item.gradeId) || !isTeachingSubject(item.subjectId)
      || !teachingSubjectMatches(item.gradeId, item.subjectId) || seen.has(item._id)) continue;
    seen.add(item._id);
    assignments.push({ _id: item._id, gradeId: item.gradeId, subjectId: item.subjectId });
  }
  return { assignments, skipped: value.length - assignments.length };
}
