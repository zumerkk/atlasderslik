#!/usr/bin/env node
'use strict';

// Real application routes/services and disposable localhost MongoDB only.
// Synthetic curriculum approvals below never represent production MEB approval.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const apiRequire = createRequire(path.join(root, 'apps/api/package.json'));
const runtime = path.join(root, '.atlas-local/runtime');
if (!fs.existsSync(path.join(runtime, 'node_modules/mongodb-memory-server/package.json'))) {
    fs.mkdirSync(runtime, { recursive: true });
    execFileSync('npm', ['install', '--prefix', runtime, '--ignore-scripts', '--no-audit', '--no-fund', 'mongodb-memory-server@11.2.0'], { stdio: 'inherit' });
}
apiRequire('ts-node').register({ project: path.join(root, 'apps/api/tsconfig.json'), transpileOnly: true });
apiRequire('reflect-metadata');
const { MongoMemoryServer } = require(path.join(runtime, 'node_modules/mongodb-memory-server'));
const { Test } = apiRequire('@nestjs/testing');
const { ValidationPipe, Logger, BadRequestException } = apiRequire('@nestjs/common');
const { getConnectionToken, getModelToken } = apiRequire('@nestjs/mongoose');
const mongoose = apiRequire('mongoose');
const request = apiRequire('supertest');
const originalFetch = globalThis.fetch;
const originalCwd = process.cwd();
const results = [];
let workspace, mongo, app, outgoing = 0;
const checked = name => { results.push(name); console.log(`PASS ${name}`); };

async function main() {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-activation-verify-'));
    // AppModule's relative .env lookup sees only this empty disposable directory.
    process.chdir(workspace);
    assert.equal(fs.existsSync(path.join(workspace, '.env')), false);
    mongo = await MongoMemoryServer.create({
        instance: { ip: '127.0.0.1', dbName: 'atlas_activation_verify' },
        binary: { version: '8.2.6', downloadDir: path.join(root, '.atlas-local/mongodb-binaries') },
    });
    const uri = mongo.getUri('atlas_activation_verify');
    assert.equal(new URL(uri).hostname, '127.0.0.1');
    Object.assign(process.env, {
        NODE_ENV: 'test', MONGO_URI: uri, JWT_SECRET: randomBytes(48).toString('hex'),
        OPENAI_API_KEY: '', GROQ_API_KEY: '', HUGGINGFACE_API_KEY: '',
        OPENAI_MODEL: 'gpt-6-luna', OPENAI_REVIEW_MODEL: 'gpt-6-sol',
        ATLAS_OPENAI_ENABLED: 'false', ATLAS_OPENAI_BUDGET_USD: '0',
        ATLAS_IMAGE_GENERATION_ENABLED: 'false', IYZICO_API_KEY: '', IYZICO_SECRET_KEY: '',
        ATLAS_VIDEO_STORAGE_DIR: path.join(workspace, 'private-videos'),
    });
    globalThis.fetch = async () => {
        outgoing++;
        throw new Error('External services are forbidden in Atlas activation verification.');
    };
    Logger.overrideLogger([]);
    const { AppModule } = require(path.join(root, 'apps/api/src/app.module.ts'));
    const { GlobalExceptionFilter } = require(path.join(root, 'apps/api/src/filters/http-exception.filter.ts'));
    const { AtlasCurriculumService, atlasAcademicYear, curriculumContentHash } = require(path.join(root, 'apps/api/src/atlas-ai/atlas-ai.curriculum.service.ts'));
    const { AiService } = require(path.join(root, 'apps/api/src/gamification/ai.service.ts'));
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: false }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0, '127.0.0.1');
    const connection = app.get(getConnectionToken());
    assert.equal(connection.host, '127.0.0.1');
    assert.equal(connection.name, 'atlas_activation_verify');
    const curriculum = app.get(AtlasCurriculumService), ai = app.get(AiService);
    assert.equal(curriculum.constructor, AtlasCurriculumService);
    assert.equal(ai.constructor, AiService);
    assert.equal(ai.isConfigured, false);
    assert.equal(ai.isOpenAiConfigured, false);
    const models = Object.fromEntries(['User', 'Grade', 'Subject', 'Unit', 'Topic', 'TeacherAssignment', 'StudentEnrollment', 'AtlasCurriculumEntry']
        .map(name => [name, app.get(getModelToken(name))]));
    const password = 'TEST_ONLY-Activation-2026!';
    const passwordHash = await apiRequire('bcrypt').hash(password, 4);
    const makeUser = (name, role, fields = {}) => models.User.create({
        email: `${name}@fixture.invalid`, firstName: 'TEST_ONLY', lastName: name,
        passwordHash, role, isActive: true, ...fields,
    });
    const users = {
        admin: await makeUser('admin', 'ADMIN'),
        teacher: await makeUser('teacher', 'TEACHER'),
        parallelTeacher: await makeUser('parallel-teacher', 'TEACHER'),
        unassignedTeacher: await makeUser('unassigned-teacher', 'TEACHER'),
        invalidTeacher: await makeUser('invalid-legacy-teacher', 'TEACHER'),
        manual: await makeUser('manual-student', 'STUDENT', { grade: 8 }),
        paid: await makeUser('paid-student', 'STUDENT', { grade: 8 }),
        foreign: await makeUser('parallel-student', 'STUDENT', { grade: 8 }),
        inactive: await makeUser('later-disabled-student', 'STUDENT', { grade: 8 }),
    };
    const http = request(app.getHttpServer()), tokens = {}, requestCounts = {};
    async function call(method, route, account, body, expected = 200) {
        let pending = http[method](route);
        if (account) {
            pending = pending.set('Authorization', `Bearer ${tokens[account]}`);
            requestCounts[account] = (requestCounts[account] || 0) + 1;
        }
        if (body !== undefined) pending = pending.send(body);
        const response = await pending;
        // Never include login bodies, credentials or bearer tokens in diagnostics.
        assert.equal(response.status, expected, `${method.toUpperCase()} ${route}: expected ${expected}, received ${response.status}`);
        return response;
    }
    for (const [account, user] of Object.entries(users)) {
        const login = await call('post', '/auth/login', null, { email: user.email, password }, 201);
        assert.equal(typeof login.body.access_token, 'string');
        tokens[account] = login.body.access_token;
    }
    const [ownClass, parallelClass] = await models.Grade.create([
        { level: 8, label: 'TEST_ONLY own cohort' }, { level: 8, label: 'TEST_ONLY parallel cohort' },
    ]);
    const [science, globalUnassigned, ownBound, foreignBound, inactiveSubject] = await models.Subject.create([
        { name: 'Fen Bilimleri', gradeLevel: 8, isActive: true },
        { name: 'İngilizce', gradeLevel: 8, isActive: true },
        { name: 'Matematik', gradeLevel: 8, gradeId: ownClass._id, isActive: true },
        { name: 'Türkçe', gradeLevel: 8, gradeId: parallelClass._id, isActive: true },
        { name: 'TEST_ONLY inactive subject', gradeLevel: 8, isActive: false },
    ]);
    await models.TeacherAssignment.create([
        { teacherId: users.teacher._id, gradeId: ownClass._id, subjectId: science._id },
        { teacherId: users.parallelTeacher._id, gradeId: parallelClass._id, subjectId: globalUnassigned._id },
        // Intentionally invalid legacy row must not manufacture subject access.
        { teacherId: users.invalidTeacher._id, gradeId: ownClass._id, subjectId: foreignBound._id },
    ]);
    await models.StudentEnrollment.create([
        { studentId: users.manual._id, gradeId: ownClass._id, accessSource: 'manual' },
        { studentId: users.foreign._id, gradeId: parallelClass._id, accessSource: 'manual' },
        { studentId: users.paid._id, gradeId: ownClass._id, accessSource: 'package', packageGrants: [{
            orderId: new mongoose.Types.ObjectId(), startsAt: new Date(Date.now() - 60000),
            expiresAt: new Date(Date.now() + 3600000), environment: 'live', unlimited: false,
        }] },
    ]);
    assert.equal(await models.AtlasCurriculumEntry.countDocuments(), 0);
    checked('real login and application services use only isolated localhost Mongo, empty provider keys and zero budget');

    const manualScope = (await call('get', '/atlas-ai/curriculum/scope', 'manual')).body;
    assert.deepEqual(manualScope.grades.map(g => g.id), [String(ownClass._id)]);
    assert.equal(manualScope.availability, 'approval-required');
    assert.ok(manualScope.subjects.some(s => s.id === String(science._id)));
    assert.ok(!manualScope.subjects.some(s => s.id === String(globalUnassigned._id)), 'an unused global catalog row is hidden until this exact class has reviewed curriculum');
    assert.ok(manualScope.subjects.some(s => s.id === String(ownBound._id)), 'a real class-bound course remains visible before approval');
    assert.ok(manualScope.subjects.every(s => s.gradeId === String(ownClass._id)));
    assert.ok(!manualScope.subjects.some(s => [String(foreignBound._id), String(inactiveSubject._id)].includes(s.id)));
    assert.equal(manualScope.topics.length, 0); assert.equal(manualScope.outcomes.length, 0);
    checked('an unapproved manual student retains the real class and courses without receiving educational outcomes');

    const paidScope = (await call('get', '/atlas-ai/curriculum/scope', 'paid')).body;
    assert.equal(paidScope.availability, 'approval-required');
    assert.deepEqual(paidScope.grades.map(g => g.id), [String(ownClass._id)]);
    assert.deepEqual(new Set(paidScope.subjects.map(s => s.id)), new Set([String(science._id), String(ownBound._id)]));
    assert.ok(paidScope.subjects.every(s => s.approvedTopicCount === 0));
    checked('package-only student sees an exact-class subject and an explicitly teacher-bound global subject, not parallel/global fallback courses');

    const noAssignment = (await call('get', '/atlas-ai/curriculum/scope', 'unassignedTeacher')).body;
    assert.equal(noAssignment.availability, 'no-active-class');
    assert.deepEqual(noAssignment.grades, []); assert.deepEqual(noAssignment.subjects, []); assert.deepEqual(noAssignment.topics, []);
    const invalidAssignment = (await call('get', '/atlas-ai/curriculum/scope', 'invalidTeacher')).body;
    assert.equal(invalidAssignment.availability, 'no-subject-assignment');
    assert.deepEqual(invalidAssignment.grades.map(g => g.id), [String(ownClass._id)]);
    assert.deepEqual(invalidAssignment.subjects, []);
    checked('unassigned and invalid-legacy teachers get truthful empty or no-subject metadata');

    const ownSelection = { gradeId: String(ownClass._id), subjectId: String(science._id) };
    await assert.rejects(curriculum.requireScope(String(users.manual._id)), BadRequestException);
    await assert.rejects(curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection), BadRequestException);
    await call('get', `/atlas-ai/curriculum/scope?gradeId=${parallelClass._id}`, 'paid', undefined, 403);
    await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${globalUnassigned._id}`, 'paid', undefined, 403);
    await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${globalUnassigned._id}`, 'manual', undefined, 403);
    await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${foreignBound._id}`, 'teacher', undefined, 403);
    checked('real requireScope remains closed before review and HTTP selections cannot broaden a class or subject grant');

    const greeting = 'merhaba nasılsın sana bir şey anlatacağım';
    // Existing Nest POST contract is 201; this exercises the screenshot text itself.
    const hello = (await call('post', '/atlas-ai/chat', 'manual', { ...ownSelection, message: greeting }, 201)).body;
    assert.match(hello.reply, /Merhaba!.*seni dinliyorum/u);
    assert.deepEqual(hello.actions, []); assert.ok(Number.isFinite(Date.parse(hello.contextUpdatedAt)));
    assert.equal(hello.generatedImage, undefined);
    assert.equal(await models.AtlasCurriculumEntry.countDocuments(), 0);
    assert.equal(outgoing, 0);
    checked('the exact compound greeting replies through the real chat route without curriculum approval or provider access');

    const png = await apiRequire('sharp')({ create: { width: 1, height: 1, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const image = `data:image/png;base64,${png.toString('base64')}`;
    const guarded = [
        { message: greeting, image },
        { message: greeting, mode: 'image' },
        { message: `${greeting}, sıvı basıncını açıkla.` },
        { message: greeting, history: [{ role: 'user', content: 'TEST_ONLY question image', image }] },
    ];
    for (const body of guarded) {
        const response = await call('post', '/atlas-ai/chat', 'manual', { ...ownSelection, ...body }, 503);
        assert.equal(response.body.reply, undefined);
    }
    assert.equal(outgoing, 0);
    checked('a valid PNG, historical image, image mode or educational suffix cannot use the fixed greeting as a generation bypass');

    await models.User.updateOne({ _id: users.inactive._id }, { $set: { isActive: false } });
    await call('post', '/atlas-ai/chat', 'inactive', { message: greeting }, 401);
    await call('get', '/atlas-ai/curriculum/scope', 'inactive', undefined, 401);
    checked('a previously authenticated account loses greeting and scope access immediately when disabled');

    const unit = await models.Unit.create({ name: 'TEST_ONLY Basınç', subjectId: science._id });
    const [ownTopic, parallelTopic] = await models.Topic.create([
        { name: 'TEST_ONLY Sıvı basıncı', unitId: unit._id },
        { name: 'TEST_ONLY Paralel kapsam', unitId: unit._id },
    ]);
    const year = atlasAcademicYear();
    assert.equal(year, '2026-2027', 'Update verified cohort fixtures when the supported official academic-year policy changes.');
    const fixture = {
        topicId: String(ownTopic._id), gradeId: String(ownClass._id), schoolYear: year,
        version: 'TEST_ONLY_2018_V1', program: 'PREVIOUS',
        sourceUrl: 'https://mufredat.meb.gov.tr/Dosyalar/201812312311937-FEN%20B%C4%B0L%C4%B0MLER%C4%B0%20%C3%96%C4%9ERET%C4%B0M%20PROGRAMI2018.pdf',
        sourceTitle: 'TEST_ONLY disposable fixture; no production curriculum approval',
        sourceLocator: 'PDF51 / printed49 / F.8.3.1.2; TEST_ONLY local fixture',
        outcomes: [{ code: 'F.8.3.1.2', text: 'Sıvı basıncını etkileyen değişkenleri tahmin eder ve tahminlerini test eder. Matematiksel bağıntılara girilmez. Gaz basıncını etkileyen değişkenlere girilmez.' }],
    };
    const draft = (await call('post', '/atlas-ai/curriculum/draft', 'admin', fixture, 201)).body;
    assert.equal(draft.status, 'draft'); assert.equal(draft.contentHash, curriculumContentHash(draft));
    assert.equal(draft.approvedBy, undefined); assert.equal(draft.approvedHash, undefined);
    await assert.rejects(curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection), BadRequestException);
    await call('patch', `/atlas-ai/curriculum/${draft._id}/approve`, 'teacher', { contentHash: draft.contentHash, reviewNote: 'TEST_ONLY teacher cannot approve.' }, 403);
    await call('patch', `/atlas-ai/curriculum/${draft._id}/approve`, 'admin', { contentHash: '0'.repeat(64), reviewNote: 'TEST_ONLY stale hash must not approve.' }, 409);
    checked('normal draft creation supplies no grant; a teacher or stale content hash cannot approve it');

    const approve = async entry => (await call('patch', `/atlas-ai/curriculum/${entry._id}/approve`, 'admin', {
        contentHash: entry.contentHash, reviewNote: 'TEST_ONLY isolated fixture review; no production or teacher attestation.',
    })).body;
    const approved = await approve(draft);
    assert.equal(approved.status, 'approved'); assert.equal(approved.approvedHash, draft.contentHash);
    const parallelDraft = (await call('post', '/atlas-ai/curriculum/draft', 'admin', { ...fixture, gradeId: String(parallelClass._id), topicId: String(parallelTopic._id) }, 201)).body;
    await approve(parallelDraft);
    const scope = await curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection);
    assert.equal(scope.availability, 'ready'); assert.equal(scope.topics.length, 1); assert.equal(scope.outcomes.length, 1);
    assert.equal(scope.topics[0].id, String(ownTopic._id)); assert.equal(scope.topics[0].gradeId, String(ownClass._id));
    assert.equal(scope.topics[0].subjectId, String(science._id));
    assert.deepEqual(scope.outcomes.map(o => ({ code: o.code, text: o.text })), fixture.outcomes);
    assert.equal(await curriculum.isCurrent(String(users.paid._id), scope), true);
    const ready = (await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${science._id}`, 'paid')).body;
    assert.equal(ready.availability, 'ready');
    assert.equal(ready.subjects.find(s => s.id === String(science._id)).approvedTopicCount, 1);
    assert.ok(!ready.topics.some(t => t.id === String(parallelTopic._id)));
    await call('get', `/atlas-ai/curriculum/scope?topicId=${parallelTopic._id}`, 'paid', undefined, 403);
    checked('normal admin hash approval opens only the real selected class/subject and retains every approved outcome restriction');

    // An administrator may review a global curriculum for this class even when
    // its only teaching assignment belongs to a parallel cohort. That approval
    // must not itself become a paid student's missing class/subject grant.
    const englishUnit = await models.Unit.create({ name: 'TEST_ONLY unassigned global English', subjectId: globalUnassigned._id });
    const englishTopic = await models.Topic.create({ name: 'TEST_ONLY global English approval', unitId: englishUnit._id });
    const englishDraft = (await call('post', '/atlas-ai/curriculum/draft', 'admin', {
        ...fixture, topicId: String(englishTopic._id), version: 'TEST_ONLY_2018_ENGLISH',
        sourceUrl: 'https://mufredat.meb.gov.tr/Dosyalar/201812411191321-%C4%B0NG%C4%B0L%C4%B0ZCE%20%C3%96%C4%9ERET%C4%B0M%20PROGRAMI%20Klas%C3%B6r%C3%BC.pdf',
        sourceTitle: 'TEST_ONLY disposable global English approval; no production attestation',
        sourceLocator: 'TEST_ONLY grade8 English / E8.1.L1',
        outcomes: [{ code: 'E8.1.L1', text: 'Students will be able to understand the specific information in short conversations on everyday topics, such as accepting and refusing an offer/invitation; making simple inquiries.' }],
    }, 201)).body;
    await approve(englishDraft);
    const unfilteredHttp = (await call('get', '/atlas-ai/curriculum/scope', 'paid')).body;
    const unfilteredRequired = await curriculum.requireScope(String(users.paid._id));
    const manualRequired = await curriculum.requireScope(String(users.manual._id));
    const deniedTopic = String(englishTopic._id);
    assert.deepEqual({
        httpExcludesUnassignedGlobalApproval: !unfilteredHttp.topics.some(t => t.id === deniedTopic),
        serviceExcludesUnassignedGlobalApproval: !unfilteredRequired.topics.some(t => t.id === deniedTopic),
        httpHasNoUnassignedGlobalOutcomes: !unfilteredHttp.outcomes.some(o => o.topicId === deniedTopic),
        serviceHasNoUnassignedGlobalOutcomes: !unfilteredRequired.outcomes.some(o => o.topicId === deniedTopic),
        manualFallbackStillAllowsApprovedGlobal: manualRequired.topics.some(t => t.id === deniedTopic),
    }, {
        httpExcludesUnassignedGlobalApproval: true, serviceExcludesUnassignedGlobalApproval: true,
        httpHasNoUnassignedGlobalOutcomes: true, serviceHasNoUnassignedGlobalOutcomes: true,
        manualFallbackStillAllowsApprovedGlobal: true,
    }, 'Unfiltered scope and requireScope must apply the same paid class/subject graph as explicit selection.');
    assert.deepEqual(unfilteredHttp.topics.map(t => t.id), [String(ownTopic._id)]);
    assert.deepEqual(unfilteredRequired.topics.map(t => t.id), [String(ownTopic._id)]);
    await call('get', `/atlas-ai/curriculum/scope?topicId=${englishTopic._id}`, 'paid', undefined, 403);
    checked('an approved same-class global course without an exact paid teaching binding is excluded even when all selectors are omitted, while manual fallback remains valid');

    const foreignScope = (await call('get', '/atlas-ai/curriculum/scope', 'foreign')).body;
    assert.equal(foreignScope.topics.length, 1); assert.equal(foreignScope.topics[0].id, String(parallelTopic._id));
    assert.equal(foreignScope.topics[0].gradeId, String(parallelClass._id));
    const teachingScope = (await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${science._id}`, 'teacher')).body;
    assert.equal(teachingScope.topics.length, 1); assert.equal(teachingScope.topics[0].id, String(ownTopic._id));
    await call('get', `/atlas-ai/curriculum/scope?studentId=${users.foreign._id}`, 'teacher', undefined, 403);
    checked('parallel students keep their own approvals and teachers cannot turn an unrelated class assignment into student subject access');

    // Deliberate test-DB corruption simulates stale/tampered approved content.
    await models.AtlasCurriculumEntry.updateOne({ _id: draft._id }, { $set: { 'outcomes.0.text': 'TEST_ONLY tampered content without a new approval hash.' } });
    await assert.rejects(curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection), BadRequestException);
    assert.equal(await curriculum.isCurrent(String(users.paid._id), scope), false);
    const held = (await call('get', `/atlas-ai/curriculum/scope?gradeId=${ownClass._id}&subjectId=${science._id}`, 'paid')).body;
    assert.equal(held.availability, 'approval-required'); assert.equal(held.topics.length, 0);
    assert.ok(held.subjects.some(s => s.id === String(science._id) && s.approvedTopicCount === 0));
    checked('changing approved content without a fresh matching hash removes outcomes but preserves honest class/course metadata');

    const revised = (await call('post', '/atlas-ai/curriculum/draft', 'admin', { ...fixture, version: 'TEST_ONLY_2018_V2' }, 201)).body;
    assert.equal(revised.status, 'draft'); assert.notEqual(revised.contentHash, draft.contentHash);
    assert.equal(revised.approvedBy, undefined); assert.equal(revised.approvedAt, undefined); assert.equal(revised.approvedHash, undefined);
    await call('patch', `/atlas-ai/curriculum/${revised._id}/approve`, 'admin', { contentHash: draft.contentHash, reviewNote: 'TEST_ONLY old revision is not current approval.' }, 409);
    await assert.rejects(curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection), BadRequestException);
    await approve(revised);
    const finalScope = await curriculum.requireScope(String(users.paid._id), undefined, undefined, ownSelection);
    assert.equal(finalScope.availability, 'ready'); assert.equal(finalScope.outcomes.length, 1);
    assert.equal(await curriculum.isCurrent(String(users.paid._id), scope), false);
    checked('redrafting clears old approval fields; only the new content hash restores a fresh approved scope');

    const status = (await call('get', '/atlas-ai/status', 'paid')).body;
    assert.equal(status.available, false); assert.equal(status.openaiConfigured, false); assert.equal(status.curriculumEnforced, true);
    const budget = await ai.budgetStatus();
    const study = await call('post', '/atlas-ai/chat', 'paid', {
        message: 'Konuyu çalış', ...ownSelection, topicId: String(ownTopic._id),
    }, 201);
    assert.ok(study.body.reply.includes(fixture.outcomes[0].code));
    assert.ok(study.body.reply.includes(fixture.outcomes[0].text));
    assert.ok(study.body.reply.includes(fixture.sourceUrl));
    await call('post', '/atlas-ai/chat', 'paid', { message: 'Konuyu çalış', ...ownSelection, topicId: String(parallelTopic._id) }, 403);
    checked('a student can study their reviewed topic with zero budget while parallel topics remain inaccessible');
    await call('post', '/atlas-ai/connection-check', null, {}, 401);
    await call('post', '/atlas-ai/connection-check', 'paid', {}, 403);
    const connectionTest = await call('post', '/atlas-ai/connection-check', 'admin', {}, 201);
    assert.deepEqual(connectionTest.body, { state: 'unconfigured' });
    checked('only active admins can check provider access, with no request when disabled');
    assert.equal(budget.state, 'disabled'); assert.equal(budget.requests, 0); assert.equal(budget.accountedUsd, 0);
    assert.equal(await connection.db.collection('atlas_openai_budget').countDocuments(), 0);
    assert.equal(outgoing, 0);
    checked('approved curriculum alone never enables billing, image generation or a provider call with disabled configuration');
    console.log(JSON.stringify({ passed: results.length, actualProviderCalls: outgoing, disposableDatabase: true,
        realNestRoutes: true, curriculumFixtureOnly: true, finalApprovedTopics: finalScope.topics.length,
        finalApprovedOutcomes: finalScope.outcomes.length, maxAccountRequests: Math.max(...Object.values(requestCounts)) }));
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
    try { if (app) await app.close(); }
    finally {
        try { if (mongo) await mongo.stop(); }
        finally {
            globalThis.fetch = originalFetch;
            process.chdir(originalCwd);
            if (workspace) fs.rmSync(workspace, { recursive: true, force: true });
        }
    }
});
