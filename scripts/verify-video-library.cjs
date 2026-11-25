#!/usr/bin/env node
'use strict';

// Real Nest routes, Mongo models and video files; disposable local data only.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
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
const { ValidationPipe, Logger } = apiRequire('@nestjs/common');
const { getConnectionToken, getModelToken } = apiRequire('@nestjs/mongoose');
const mongoose = apiRequire('mongoose');
const request = apiRequire('supertest');
const originalFetch = globalThis.fetch;
const originalCwd = process.cwd();
const results = [];
let workspace, mongo, app, outgoing = 0;
const checked = name => { results.push(name); console.log(`PASS ${name}`); };

async function main() {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-video-library-'));
    process.chdir(workspace);
    mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'atlas_video_library_verify' },
        binary: { version: '8.2.6', downloadDir: path.join(root, '.atlas-local/mongodb-binaries') } });
    const uri = mongo.getUri('atlas_video_library_verify');
    assert.equal(new URL(uri).hostname, '127.0.0.1');
    Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: uri, JWT_SECRET: randomUUID() + randomUUID(),
        OPENAI_API_KEY: '', GROQ_API_KEY: '', HUGGINGFACE_API_KEY: '', ATLAS_OPENAI_ENABLED: 'false', ATLAS_OPENAI_BUDGET_USD: '0',
        IYZICO_API_KEY: '', IYZICO_SECRET_KEY: '', ATLAS_VIDEO_STORAGE_DIR: path.join(workspace, 'private-videos') });
    globalThis.fetch = async () => { outgoing++; throw new Error('External services are forbidden in this verification.'); };
    Logger.overrideLogger([]);
    const { AppModule } = require(path.join(root, 'apps/api/src/app.module.ts'));
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: false }));
    await app.listen(0, '127.0.0.1');
    const connection = app.get(getConnectionToken());
    assert.equal(connection.host, '127.0.0.1'); assert.equal(connection.name, 'atlas_video_library_verify');
    const models = Object.fromEntries(['User', 'Grade', 'Subject', 'Unit', 'Topic', 'TeacherAssignment', 'StudentEnrollment', 'Video', 'AtlasCurriculumEntry', 'LessonVideoJob'].map(name => [name, app.get(getModelToken(name))]));
    const password = 'Synthetic-Video-2026!';
    const passwordHash = await apiRequire('bcrypt').hash(password, 4);
    const addUser = (name, role) => models.User.create({ email: `${name}@fixture.invalid`, firstName: 'TEST_ONLY', lastName: name, passwordHash, role, isActive: true });
    const users = { admin: await addUser('admin', 'ADMIN'), teacher: await addUser('teacher', 'TEACHER'), otherTeacher: await addUser('otherteacher', 'TEACHER'), student: await addUser('student', 'STUDENT'), peer: await addUser('peer', 'STUDENT') };
    const http = request(app.getHttpServer()), tokens = {};
    async function call(method, route, role, body, expected = 200) {
        let pending = http[method](route);
        if (role) pending = pending.set('Authorization', `Bearer ${tokens[role]}`);
        if (body !== undefined) pending = pending.send(body);
        const response = await pending;
        assert.equal(response.status, expected, `${method} ${route}: ${JSON.stringify(response.body)}`);
        return response;
    }
    for (const [role, user] of Object.entries(users)) tokens[role] = (await call('post', '/auth/login', null, { email: user.email, password }, 201)).body.access_token;
    const classes = await models.Grade.create([{ level: 6, label: 'TEST Pusula' }, { level: 7, label: 'TEST Keşif' }, { level: 7, label: 'TEST Yıldız' }, { level: 8, label: 'TEST Gold Star' }, { level: 7, label: 'TEST Başka Şube' }]);
    const subjects = await models.Subject.create([6, 7, 8].map(gradeLevel => ({ name: 'Fen Bilimleri', gradeLevel, isActive: true })));
    const subjectFor = grade => subjects.find(subject => subject.gradeLevel === grade.level);
    const ownPairs = [];
    for (const grade of classes.slice(0, 4)) {
        const fields = { teacherId: String(users.teacher._id), gradeId: String(grade._id), subjectId: String(subjectFor(grade)._id) };
        const response = await call('post', '/education/teacher-assignments', 'admin', fields, 201);
        ownPairs.push({ ...fields, assignmentId: response.body._id });
    }
    await call('post', '/education/teacher-assignments', 'admin', ownPairs[0] && { teacherId: ownPairs[0].teacherId, gradeId: ownPairs[0].gradeId, subjectId: ownPairs[0].subjectId }, 409);
    await call('post', '/education/teacher-assignments', 'teacher', { teacherId: ownPairs[0].teacherId, gradeId: ownPairs[0].gradeId, subjectId: ownPairs[0].subjectId }, 403);
    checked('normal teacher/admin login, global subjects and separate grants for four actual class shapes');

    const foreignSubject = await models.Subject.create({ name: 'Sınıfa bağlı Fen', gradeLevel: 7, gradeId: classes[4]._id, isActive: true });
    await call('post', '/education/teacher-assignments', 'admin', { teacherId: ownPairs[0].teacherId, gradeId: String(classes[2]._id), subjectId: String(foreignSubject._id) }, 400);
    await call('post', '/education/teacher-assignments', 'admin', { teacherId: String(users.student._id), gradeId: ownPairs[0].gradeId, subjectId: ownPairs[0].subjectId }, 400);
    await models.TeacherAssignment.create([{ teacherId: users.teacher._id, gradeId: new mongoose.Types.ObjectId(), subjectId: subjects[0]._id }, { teacherId: users.teacher._id, gradeId: classes[2]._id, subjectId: foreignSubject._id }]);
    const mine = (await call('get', '/education/teacher-assignments/mine', 'teacher')).body;
    assert.equal(mine.length, 4); assert.deepEqual(new Set(mine.map(row => row._id)), new Set(ownPairs.map(pair => pair.assignmentId)));
    checked('invalid new assignments denied; dangling and wrong-cohort legacy assignments excluded without deleting history');

    const links = [];
    for (const pair of ownPairs) links.push((await call('post', '/education/videos', 'teacher', { title: 'TEST_ONLY sınıf kaydı', videoUrl: 'https://example.invalid/lesson', gradeId: pair.gradeId, subjectId: pair.subjectId }, 201)).body);
    assert.deepEqual(links.map(video => String(video.gradeId)), ownPairs.map(pair => pair.gradeId));
    checked('link creation succeeds separately for Pusula, Keşif, Yıldız and Gold Star equivalents');
    await call('patch', `/education/subjects/${subjects[1]._id}`, 'admin', { gradeId: ownPairs[2].gradeId }, 409);
    assert.equal((await models.Subject.findById(subjects[1]._id).lean()).gradeId, undefined);
    const updatedSubject = (await call('patch', `/education/subjects/${subjects[1]._id}`, 'admin', { name: 'TEST_ONLY Fen Bilimleri', zoomUrl: 'https://example.invalid/test-meeting' })).body;
    assert.equal(updatedSubject.name, 'TEST_ONLY Fen Bilimleri');
    assert.equal((await models.Subject.findById(subjects[1]._id).lean()).gradeId, undefined);
    assert.equal((await call('get', '/education/teacher-assignments/mine', 'teacher')).body.length, 4);
    checked('editing a shared subject cannot hide another cohort; metadata updates preserve its scope and teacher choices');
    await models.StudentEnrollment.create([{ studentId: users.student._id, gradeId: classes[2]._id, accessSource: 'manual' }, { studentId: users.peer._id, gradeId: classes[1]._id, accessSource: 'manual' }]);
    const studentLinks = (await call('get', '/education/videos', 'student')).body;
    assert.equal(studentLinks.length, 1); assert.equal(String(studentLinks[0].gradeId._id), String(classes[2]._id));
    checked('same-level parallel class links remain private');

    const fixture = path.join(workspace, 'one-second.mp4');
    execFileSync(apiRequire('ffmpeg-static'), ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', fixture], { timeout: 30000 });
    const status = (await call('get', '/lesson-videos/status', 'teacher')).body;
    assert.equal(status.uploadReady, true); assert.equal(status.summaryReady, false);
    assert.equal(await models.AtlasCurriculumEntry.countDocuments(), 0);
    async function upload(role, fields, expected) {
        let pending = http.post('/lesson-videos/upload').set('Authorization', `Bearer ${tokens[role]}`);
        for (const [key, value] of Object.entries({ title: 'TEST_ONLY yüklenen kayıt', ...fields })) pending = pending.field(key, String(value));
        const response = await pending.attach('file', fixture, { filename: 'test-lesson.mp4', contentType: 'video/mp4' });
        assert.equal(response.status, expected, `upload: ${JSON.stringify(response.body)}`);
        return response;
    }
    const fields = { gradeId: ownPairs[2].gradeId, subjectId: ownPairs[2].subjectId };
    const uploaded = (await upload('teacher', fields, 201)).body;
    assert.ok(uploaded._id);
    const unit = await models.Unit.create({ name: 'TEST_ONLY Basınç', subjectId: subjects[1]._id });
    const topic = await models.Topic.create({ name: 'TEST_ONLY Onaysız konu', unitId: unit._id });
    await upload('teacher', { ...fields, topicId: topic._id }, 201);
    checked('real MP4 files upload without OpenAI or curriculum approvals, with an optional valid unapproved topic');

    const wrongUnit = await models.Unit.create({ name: 'TEST_ONLY başka ders', subjectId: subjects[0]._id });
    const wrongTopic = await models.Topic.create({ name: 'TEST_ONLY yabancı konu', unitId: wrongUnit._id });
    const before = await models.Video.countDocuments();
    await upload('teacher', { ...fields, topicId: wrongTopic._id }, 400);
    await upload('teacher', { ...fields, subjectId: foreignSubject._id }, 400);
    await upload('teacher', { gradeId: classes[4]._id, subjectId: subjects[1]._id }, 403);
    await upload('student', fields, 403);
    assert.equal(await models.Video.countDocuments(), before);
    checked('foreign topics, wrong-cohort subjects, unassigned classes and student uploads create no video');

    const playback = (await call('post', `/lesson-videos/${uploaded._id}/playback`, 'student', {} ,201)).body;
    await call('post', `/lesson-videos/${uploaded._id}/playback`, 'peer', {}, 403);
    await call('post', `/lesson-videos/${uploaded._id}/playback`, 'otherTeacher', {}, 403);
    await call('get', `/lesson-videos/${uploaded._id}/stream`, null, undefined, 401);
    const stream = await http.get(playback.path).set('Range', 'bytes=0-63').buffer(true).parse((response, done) => { const chunks=[]; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => done(null, Buffer.concat(chunks))); });
    assert.equal(stream.status, 206); assert.equal(stream.body.length, 64);
    checked('uploaded recording plays privately with a signed range ticket, never to a parallel class or another teacher');
    await call('post', `/lesson-videos/${uploaded._id}/summary`, 'teacher', {}, 403);
    assert.equal(await models.LessonVideoJob.countDocuments(), 0);
    assert.equal(outgoing, 0);
    checked('AI summary still requires approved curriculum and no external service is called');
    await call('delete', `/lesson-videos/${uploaded._id}`, 'teacher');
    assert.equal(await models.Video.countDocuments({ _id: uploaded._id }), 0);
    console.log(JSON.stringify({ passed: results.length, actualProviderCalls: outgoing, disposableDatabase: true, actualVideoFile: true }));
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
    globalThis.fetch = originalFetch;
    process.chdir(originalCwd);
    if (workspace) fs.rmSync(workspace, { recursive: true, force: true });
});
