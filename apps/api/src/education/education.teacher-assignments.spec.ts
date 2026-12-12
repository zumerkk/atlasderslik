import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { UserRole } from '@repo/shared';
import { Types } from 'mongoose';
import { EducationService } from './education.service';

const teacherId = '507f1f77bcf86cd799439011';
const gradeId = '507f1f77bcf86cd799439012';
const otherGradeId = '507f1f77bcf86cd799439013';
const subjectId = '507f1f77bcf86cd799439014';
const assignmentId = '507f1f77bcf86cd799439015';
const oid = (id: string) => new Types.ObjectId(id);
const teacher = () => ({ _id: oid(teacherId), role: UserRole.TEACHER, isActive: true });
const grade = (id = gradeId) => ({ _id: oid(id), level: 8, label: 'Aynı seviyedeki bağımsız sınıf', isActive: true });
const subject = () => ({ _id: oid(subjectId), name: 'Fen Bilimleri', gradeLevel: 8, gradeId: null as Types.ObjectId | null, isActive: true });
const payload = () => ({ teacherId, gradeId, subjectId });
const row = (classId = gradeId) => ({ _id: oid(assignmentId), teacherId: oid(teacherId), gradeId: grade(classId), subjectId: subject(), notes: 'Korunacak not' });

function query<T>(value: T) {
  const result = {
    exec: jest.fn(async () => value), select: jest.fn(), lean: jest.fn(), populate: jest.fn(), sort: jest.fn(),
  };
  for (const method of ['select', 'lean', 'populate', 'sort'] as const) result[method].mockReturnValue(result);
  return result;
}
const model = () => ({
  findById: jest.fn((_id?: unknown) => query<unknown>(null)),
  find: jest.fn((_filter?: unknown) => query<unknown[]>([])),
  create: jest.fn(async (data: unknown) => data),
});

describe('Teacher assignment hierarchy integrity', () => {
  let models: ReturnType<typeof model>[];
  let service: EducationService;
  beforeEach(() => {
    models = Array.from({ length: 15 }, model);
    const Service = EducationService as unknown as new (...models: ReturnType<typeof model>[]) => EducationService;
    service = new Service(...models);
    models[14].findById.mockReturnValue(query(teacher()));
    models[0].findById.mockImplementation(id => query(grade(String(id))));
    models[1].findById.mockReturnValue(query(subject()));
  });

  it('assigns the same global subject independently to two same-level cohorts without remapping IDs or names', async () => {
    await service.createTeacherAssignment(payload());
    await service.createTeacherAssignment({ ...payload(), gradeId: otherGradeId });
    expect(models[8].create.mock.calls.map(([data]) => data)).toEqual([
      { teacherId: oid(teacherId), gradeId: oid(gradeId), subjectId: oid(subjectId), notes: '' },
      { teacherId: oid(teacherId), gradeId: oid(otherGradeId), subjectId: oid(subjectId), notes: '' },
    ]);
    expect(models[1].findById).toHaveBeenNthCalledWith(1, oid(subjectId));
    expect(models[1].findById).toHaveBeenNthCalledWith(2, oid(subjectId));
    expect(models[1].find).not.toHaveBeenCalled();
  });

  it('accepts a subject explicitly bound to the selected class and preserves only the documented fields', async () => {
    models[1].findById.mockReturnValue(query({ ...subject(), gradeId: oid(gradeId) }));
    await expect(service.createTeacherAssignment({ ...payload(), notes: '  Konu takibi  ' })).resolves.toEqual({
      teacherId: oid(teacherId), gradeId: oid(gradeId), subjectId: oid(subjectId), notes: 'Konu takibi',
    });
  });

  it.each([1, 8, 12])('preserves existing education grade-level support for %i', async level => {
    models[0].findById.mockReturnValue(query({ ...grade(), level }));
    models[1].findById.mockReturnValue(query({ ...subject(), gradeLevel: level }));
    await expect(service.createTeacherAssignment(payload())).resolves.toBeDefined();
  });

  it.each([
    [14, null], [14, { ...teacher(), isActive: false }], [14, { ...teacher(), isActive: undefined }],
    ...[UserRole.STUDENT, UserRole.PARENT, UserRole.ADMIN, UserRole.SUPERADMIN].map(role => [14, { ...teacher(), role }]),
    [0, null], [0, { ...grade(), isActive: false }], [0, { ...grade(), isActive: undefined }],
    ...[0, 13, 8.5, '8'].map(level => [0, { ...grade(), level }]),
    [1, null], [1, { ...subject(), isActive: false }], [1, { ...subject(), isActive: undefined }],
    [1, { ...subject(), gradeLevel: 7 }], [1, { ...subject(), gradeId: oid(otherGradeId) }],
  ] as [number, unknown][])('rejects an invalid teacher/class/subject hierarchy before writing (%i, %p)', async (index, invalid) => {
    models[index].findById.mockReturnValue(query(invalid));
    await expect(service.createTeacherAssignment(payload())).rejects.toBeInstanceOf(BadRequestException);
    expect(models[8].create).not.toHaveBeenCalled();
  });

  it.each([
    null, [], {}, { ...payload(), teacherId: 'invalid' }, { ...payload(), gradeId: null },
    { ...payload(), subjectId: 12 }, { ...payload(), gradeId: '' },
    { ...payload(), isActive: true }, { ...payload(), gradeIds: [gradeId, otherGradeId] },
    { ...payload(), notes: { $set: 'forged' } }, { ...payload(), notes: 'x'.repeat(2001) },
  ])('rejects malformed IDs, extra fields and non-text notes (%p)', async invalid => {
    await expect(service.createTeacherAssignment(invalid)).rejects.toBeInstanceOf(BadRequestException);
    expect(models[8].create).not.toHaveBeenCalled();
    expect(models[14].findById).not.toHaveBeenCalled();
  });

  it('preserves the duplicate-assignment conflict from the compound unique index', async () => {
    models[8].create.mockRejectedValueOnce(Object.assign(new Error('duplicate fixture'), { code: 11000 }));
    await expect(service.createTeacherAssignment(payload())).rejects.toBeInstanceOf(ConflictException);
    expect(models[8].create).toHaveBeenCalledTimes(1);
  });

  it('propagates a storage error without turning it into a successful or duplicate assignment', async () => {
    const error = new Error('fixture storage unavailable');
    models[8].create.mockRejectedValueOnce(error);
    await expect(service.createTeacherAssignment(payload())).rejects.toBe(error);
  });

  it('returns valid global and exact-class choices while excluding orphaned, inactive or incompatible records', async () => {
    const global = row(), parallelGlobal = row(otherGradeId);
    const bound = { ...row(), subjectId: { ...subject(), gradeId: oid(gradeId) } };
    const legacyGlobal = { ...row(), subjectId: { ...subject(), gradeId: undefined } };
    const invalid = [
      { ...row(), gradeId: null }, { ...row(), subjectId: null },
      { ...row(), gradeId: { ...grade(), isActive: false } },
      { ...row(), gradeId: { ...grade(), isActive: undefined } },
      { ...row(), gradeId: { ...grade(), level: 13 } },
      { ...row(), gradeId: { ...grade(), level: 8.5 } },
      { ...row(), subjectId: { ...subject(), isActive: false } },
      { ...row(), subjectId: { ...subject(), isActive: undefined } },
      { ...row(), subjectId: { ...subject(), gradeLevel: 7 } },
      { ...row(), subjectId: { ...subject(), gradeId: oid(otherGradeId) } },
    ];
    const assignments = query<unknown[]>([global, ...invalid, parallelGlobal, bound, legacyGlobal]);
    models[8].find.mockReturnValue(assignments);
    await expect(service.getMyAssignments(teacherId)).resolves.toEqual([global, parallelGlobal, bound, legacyGlobal]);
    expect(models[8].find).toHaveBeenCalledWith({ teacherId: oid(teacherId) });
    expect(assignments.populate).toHaveBeenNthCalledWith(1, {
      path: 'gradeId', select: 'level label isActive', match: { isActive: true },
    });
    expect(assignments.populate).toHaveBeenNthCalledWith(2, {
      path: 'subjectId', select: 'name gradeLevel gradeId isActive +zoomUrl +zoomMeetingId +zoomPasscode', match: { isActive: true },
    });
    expect(models[8].create).not.toHaveBeenCalled();
  });

  it.each([null, { ...teacher(), isActive: false }])('does not query assignments for removed or inactive callers (%p)', async actor => {
    models[14].findById.mockReturnValue(query(actor));
    await expect(service.getMyAssignments(teacherId)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(models[8].find).not.toHaveBeenCalled();
  });

  it('refuses a student using a teacher account endpoint', async () => {
    models[14].findById.mockReturnValue(query({ ...teacher(), role: UserRole.STUDENT }));
    await expect(service.getMyAssignments(teacherId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(models[8].find).not.toHaveBeenCalled();
  });

  it('preserves invalid historical rows in the authorized admin audit view for repair', async () => {
    models[14].findById.mockReturnValue(query({ ...teacher(), role: UserRole.ADMIN }));
    const stale = { ...row(), gradeId: null }, assignments = query<unknown[]>([stale]);
    models[8].find.mockReturnValue(assignments);
    await expect(service.getTeacherAssignments({}, teacherId)).resolves.toEqual([stale]);
    expect(models[8].find).toHaveBeenCalledWith({});
    expect(assignments.populate).toHaveBeenCalledWith('gradeId', 'level label');
    expect(models[8].create).not.toHaveBeenCalled();
  });
});
