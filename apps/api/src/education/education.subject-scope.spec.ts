import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createRequire } from 'node:module';
import { Types } from 'mongoose';
import { EducationService } from './education.service';

// Use the query matcher already required by Mongoose, so fixture conflicts must
// actually satisfy the production Mongo filters, including legacy string IDs.
const sift = createRequire(require.resolve('mongoose'))('sift').default as (filter: any) => (row: any) => boolean;
const subjectId = '507f1f77bcf86cd799439011';
const gradeA = '507f1f77bcf86cd799439012';
const gradeB = '507f1f77bcf86cd799439013';
const grade6 = '507f1f77bcf86cd799439014';
const inactiveGrade = '507f1f77bcf86cd799439015';
const oid = (id: string) => new Types.ObjectId(id);
const content = (patch: Record<string, unknown> = {}) => ({ _id: new Types.ObjectId(), subjectId: oid(subjectId), gradeId: oid(gradeA), gradeLevel: 7, ...patch });

function query<T>(value: T) {
    const result = { exec: jest.fn(async () => value), select: jest.fn(), lean: jest.fn(), populate: jest.fn() };
    for (const method of ['select', 'lean', 'populate'] as const) result[method].mockReturnValue(result);
    return result;
}

function model() {
    const rows: any[] = [];
    return {
        rows,
        findById: jest.fn((id: unknown) => query(rows.find(row => String(row._id) === String(id)) ?? null)),
        find: jest.fn((filter: any) => query(rows.filter(sift(filter)))),
        findByIdAndUpdate: jest.fn((id: unknown, patch: any, _options?: any) => query({ ...rows.find(row => String(row._id) === String(id)), ...patch })),
        findOneAndUpdate: jest.fn((filter: any, patch: any, _options?: any) => {
            const found = rows.find(sift(filter));
            return query(found ? { ...found, ...patch.$set } : null);
        }),
        collection: { findOne: jest.fn(async (filter: any, _options?: any) => rows.find(sift(filter)) ?? null) },
    };
}

describe('Subject scope changes preserve existing class and content references', () => {
    let models: ReturnType<typeof model>[];
    let service: EducationService;
    const grade = (id: string, level = 7, isActive = true) => ({ _id: oid(id), level, isActive });
    beforeEach(() => {
        models = Array.from({ length: 15 }, model);
        const Service = EducationService as unknown as new (...models: ReturnType<typeof model>[]) => EducationService;
        service = new Service(...models);
        models[0].rows.push(grade(gradeA), grade(gradeB), grade(grade6, 6), grade(inactiveGrade, 7, false));
        models[1].rows.push({ _id: oid(subjectId), name: 'İngilizce', gradeLevel: 7, isActive: true, gradeId: null });
    });
    function noWrite() {
        expect(models[1].findByIdAndUpdate).not.toHaveBeenCalled();
        expect(models[1].findOneAndUpdate).not.toHaveBeenCalled();
    }

    it('rejects binding a shared English subject used by two active cohorts to one class', async () => {
        models[8].rows.push(content(), content({ gradeId: oid(gradeB) }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
        expect(models[1].rows[0].gradeId).toBeNull();
        expect(models[8].rows.map(row => String(row.gradeId))).toEqual([gradeA, gradeB]);
    });

    it.each([8, 11])('rejects incompatible teacher/timetable class references (%i)', async index => {
        models[index].rows.push(content({ gradeId: oid(gradeB) }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it.each([5, 4, 6, 12, 10])('rejects explicit foreign-cohort video, lesson, assignment, test or question (%i)', async index => {
        models[index].rows.push(content({ gradeId: oid(gradeB) }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it.each([5, 4, 6, 12, 10])('rejects an incompatible content level even when its explicit class matches (%i)', async index => {
        models[index].rows.push(content({ gradeLevel: 6 }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it('does not ignore legacy string subject/class IDs or inactive historical content', async () => {
        models[5].rows.push(content({ subjectId, gradeId: gradeB, gradeLevel: '7', isActive: false }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it('allows a compatible binding and preserves all existing reference IDs', async () => {
        for (const index of [8, 11, 5, 4, 6]) models[index].rows.push(content());
        for (const index of [12, 10]) models[index].rows.push(content({ gradeId: undefined }));
        models[2].rows.push({ _id: new Types.ObjectId(), subjectId: oid(subjectId), name: 'Konu ünitesi' });
        const before = models.map(model => JSON.stringify(model.rows));
        const result = await service.updateSubject(subjectId, { gradeId: gradeA, name: 'İngilizce' });
        expect(String(result?.gradeId)).toBe(gradeA);
        expect(result?.gradeLevel).toBe(7);
        expect(models[1].findOneAndUpdate).toHaveBeenCalledWith(
            { _id: oid(subjectId), gradeId: null, gradeLevel: 7 },
            { $set: { gradeId: oid(gradeA), gradeLevel: 7, name: 'İngilizce' } },
            { returnDocument: 'after', runValidators: true },
        );
        expect(models.map(model => JSON.stringify(model.rows))).toEqual(before);
    });

    it('changes an unused shared subject level without remapping references', async () => {
        const result = await service.updateSubject(subjectId, { gradeLevel: 6 });
        expect(result?.gradeLevel).toBe(6);
        expect(result?.gradeId).toBeNull();
    });

    it('rejects a level change with an existing teacher/class binding', async () => {
        models[8].rows.push(content());
        await expect(service.updateSubject(subjectId, { gradeLevel: 6 })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it('rejects moving existing units and their topic tree to a new level', async () => {
        models[2].rows.push({ _id: new Types.ObjectId(), subjectId: oid(subjectId), name: 'Mevcut ünite' });
        await expect(service.updateSubject(subjectId, { gradeLevel: 6 })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it.each([5, 4, 6, 12, 10])('rejects making class-private unscoped content shared (%i)', async index => {
        models[1].rows[0].gradeId = oid(gradeA);
        models[index].rows.push(content({ gradeId: undefined }));
        await expect(service.updateSubject(subjectId, { gradeId: null })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it.each(['zoomUrl', 'zoomMeetingId', 'zoomPasscode'])('rejects broadening stored meeting credentials even if the patch clears %s', async field => {
        models[1].rows[0].gradeId = oid(gradeA);
        models[1].rows[0][field] = 'private-test-only';
        await expect(service.updateSubject(subjectId, { gradeId: null, [field]: '' })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it('rejects moving implicit class-private content to another same-level class', async () => {
        models[1].rows[0].gradeId = oid(gradeA);
        models[6].rows.push(content({ gradeId: undefined }));
        await expect(service.updateSubject(subjectId, { gradeId: gradeB })).rejects.toBeInstanceOf(ConflictException);
        noWrite();
    });

    it('allows explicitly requested sharing only when content retains exact classes and there is no private meeting', async () => {
        models[1].rows[0].gradeId = oid(gradeA);
        models[8].rows.push(content(), content({ gradeId: oid(gradeB) }));
        models[5].rows.push(content());
        const result = await service.updateSubject(subjectId, { gradeId: null });
        expect(result?.gradeId).toBeNull();
        expect(models[5].rows[0].gradeId).toEqual(oid(gradeA));
        expect(models[8].rows).toHaveLength(2);
    });

    it('keeps same-scope name/icon/Zoom edits working despite unrelated legacy assignment defects', async () => {
        models[1].rows[0].gradeId = oid(gradeA);
        models[8].rows.push(content({ gradeId: oid(gradeB) }));
        await service.updateSubject(subjectId, { gradeId: gradeA, gradeLevel: 7, name: 'İngilizce', zoomUrl: 'https://example.invalid/meeting' });
        expect(models[1].findByIdAndUpdate).toHaveBeenCalled();
        expect(models[8].collection.findOne).not.toHaveBeenCalled();
    });

    it('keeps ordinary metadata edits on the established update path', async () => {
        const patch = { name: 'İngilizce', icon: 'book', zoomUrl: 'https://example.invalid/meeting' };
        await service.updateSubject(subjectId, patch);
        expect(models[1].findByIdAndUpdate).toHaveBeenCalledWith(subjectId, patch, { new: true });
        expect(models[1].findById).not.toHaveBeenCalled();
        expect(models[0].findById).not.toHaveBeenCalled();
    });

    it.each([0, 13, 6.5, '7', null, { $set: 7 }])('rejects an invalid explicitly supplied level (%p)', async gradeLevel => {
        await expect(service.updateSubject(subjectId, { gradeLevel })).rejects.toBeInstanceOf(BadRequestException);
        noWrite();
    });

    it.each([{ gradeId: 'invalid' }, { gradeId: '' }, { gradeId: { $ne: null } }, { $set: { gradeId: gradeA } }, { $unset: { gradeId: 1 } }])('rejects malformed IDs and update operators (%p)', async patch => {
        await expect(service.updateSubject(subjectId, patch)).rejects.toBeInstanceOf(BadRequestException);
        noWrite();
    });

    it('rejects an inactive target class', async () => {
        await expect(service.updateSubject(subjectId, { gradeId: inactiveGrade })).rejects.toBeInstanceOf(BadRequestException);
        noWrite();
    });

    it('rejects an explicit level that contradicts the target class instead of silently overwriting it', async () => {
        await expect(service.updateSubject(subjectId, { gradeId: gradeA, gradeLevel: 6 })).rejects.toBeInstanceOf(BadRequestException);
        noWrite();
    });

    it('rejects changing the level of a bound subject without a matching class', async () => {
        models[1].rows[0].gradeId = oid(gradeA);
        await expect(service.updateSubject(subjectId, { gradeLevel: 6 })).rejects.toBeInstanceOf(BadRequestException);
        noWrite();
    });

    it('returns not found for a missing target class or subject', async () => {
        await expect(service.updateSubject(subjectId, { gradeId: new Types.ObjectId().toString() })).rejects.toBeInstanceOf(NotFoundException);
        await expect(service.updateSubject(new Types.ObjectId().toString(), { gradeLevel: 7 })).rejects.toBeInstanceOf(NotFoundException);
        noWrite();
    });

    it('rejects a concurrent scope change instead of overwriting another editor', async () => {
        models[1].findOneAndUpdate.mockReturnValueOnce(query(null));
        await expect(service.updateSubject(subjectId, { gradeId: gradeA })).rejects.toBeInstanceOf(ConflictException);
        expect(models[1].findByIdAndUpdate).not.toHaveBeenCalled();
    });
});
