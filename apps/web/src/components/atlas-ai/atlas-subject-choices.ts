import type { AtlasChatGrade, AtlasChatSubject } from "./atlas-chat-scope";

const normalizedName = (name: string) => name.normalize("NFKC").replace(/\p{Cf}/gu, "").toLocaleLowerCase("tr-TR").replace(/\s+/gu, " ").trim();
const identity = (subject: AtlasChatSubject) => `${subject.gradeId}:${subject.gradeLevel}:${normalizedName(subject.name)}`;

/** A display subset of server-authorized pairs; never remap IDs or merge outcomes. */
export function atlasDisplaySubjects(subjects: AtlasChatSubject[]): AtlasChatSubject[] {
    const exactPairs = new Set<string>();
    const unique = subjects.filter(subject => {
        const key = `${subject.gradeId}:${subject.id}`;
        if (exactPairs.has(key)) return false;
        exactPairs.add(key);
        return true;
    });
    const assigned = new Set(unique.filter(subject => subject.hasTeachingAssignment === true).map(identity));
    const approved = new Set(unique.filter(subject => subject.approvedTopicCount > 0).map(identity));
    return unique.filter(subject => {
        // Old responses do not establish actual assignments; don't infer them.
        if (subject.hasTeachingAssignment === undefined) return true;
        if (assigned.has(identity(subject))) return subject.hasTeachingAssignment;
        if (approved.has(identity(subject))) return subject.approvedTopicCount > 0;
        return true;
    });
}

export function atlasSubjectClassLabel(subject: Pick<AtlasChatSubject, "gradeId" | "gradeLevel">, grades: AtlasChatGrade[]): string {
    return grades.find(grade => grade.id === subject.gradeId)?.label.trim() || `${subject.gradeLevel}. sınıf`;
}
