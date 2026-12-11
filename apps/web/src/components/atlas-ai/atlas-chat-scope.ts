import { atlasDisplaySubjects } from "./atlas-subject-choices";

export interface AtlasChatGrade { id: string; level: number; label: string }
export interface AtlasChatSubject {
    id: string; name: string; gradeId: string; gradeLevel: number; approvedTopicCount: number;
    hasTeachingAssignment?: boolean; hasClassBinding?: boolean;
}
export type AtlasScopeAvailability = "ready" | "no-active-class" | "no-subject-assignment" | "approval-required" | "selection-required";
export interface AtlasChatScope { grades: AtlasChatGrade[]; subjects: AtlasChatSubject[]; availability: AtlasScopeAvailability | null }

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const level = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12;

/** Display metadata does not create approved topics or grant lesson access. */
export function readAtlasChatScope(value: unknown): AtlasChatScope {
    const data = record(value);
    const grades = (Array.isArray(data.grades) ? data.grades : []).flatMap(item => {
        const grade = record(item);
        return typeof grade.id === "string" && grade.id && level(grade.level) && typeof grade.label === "string"
            ? [{ id: grade.id, level: grade.level, label: grade.label }] : [];
    });
    const subjects = atlasDisplaySubjects((Array.isArray(data.subjects) ? data.subjects : []).flatMap(item => {
        const subject = record(item);
        return typeof subject.id === "string" && subject.id && typeof subject.name === "string" && subject.name
            && typeof subject.gradeId === "string" && grades.some(grade => grade.id === subject.gradeId && grade.level === subject.gradeLevel)
            && level(subject.gradeLevel) && typeof subject.approvedTopicCount === "number" && Number.isInteger(subject.approvedTopicCount) && subject.approvedTopicCount >= 0
            ? [{ id: subject.id, name: subject.name, gradeId: subject.gradeId, gradeLevel: subject.gradeLevel, approvedTopicCount: subject.approvedTopicCount,
                ...(typeof subject.hasTeachingAssignment === "boolean" ? { hasTeachingAssignment: subject.hasTeachingAssignment } : {}),
                ...(typeof subject.hasClassBinding === "boolean" ? { hasClassBinding: subject.hasClassBinding } : {}),
            }] : [];
    }));
    const topicCount = Array.isArray(data.topics) ? data.topics.length : 0;
    const explicit = data.availability;
    const availability: AtlasScopeAvailability | null = ["ready", "no-active-class", "no-subject-assignment", "approval-required", "selection-required"].includes(String(explicit))
        ? explicit as AtlasScopeAvailability
        : topicCount ? "ready" : !Array.isArray(data.grades) ? null : !grades.length ? "no-active-class"
            : Array.isArray(data.subjects) && !subjects.length ? "no-subject-assignment" : "approval-required";
    return { grades, subjects, availability };
}

export const atlasSubjectKey = (subject: Pick<AtlasChatSubject, "id" | "gradeId">) => `${subject.gradeId}:${subject.id}`;
