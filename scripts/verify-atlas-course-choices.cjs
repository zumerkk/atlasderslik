#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const apiRequire = createRequire(path.join(root, 'apps/api/package.json'));
apiRequire('ts-node').register({ project: path.join(root, 'apps/api/tsconfig.json'), transpileOnly: true });
const { atlasDisplaySubjects, atlasSubjectClassLabel } = require(path.join(root, 'apps/web/src/components/atlas-ai/atlas-subject-choices.ts'));
const { readAtlasChatScope } = require(path.join(root, 'apps/web/src/components/atlas-ai/atlas-chat-scope.ts'));
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`PASS ${name}`); };
const subject = (id, patch = {}) => ({ id, gradeId: 'rota', gradeLevel: 6, name: 'Fen Bilimleri', approvedTopicCount: 0, hasTeachingAssignment: false, ...patch });

check('assigned canonical grade 6 course hides only its unassigned same-class lowercase alias', () => {
  const actual = subject('69d18b4aa4bbbb67acbed9f2', { hasTeachingAssignment: true, approvedTopicCount: 7 });
  const alias = subject('6abc1c549b662327f7977768', { name: 'fen bilimleri', hasClassBinding: true });
  assert.deepEqual(atlasDisplaySubjects([alias, actual]), [actual]);
});
check('the assigned grade 8 subject keeps its own ID even when a different unassigned fallback has approvals', () => {
  const actual = subject('6a5e46ed76ea5fbfbf5e0ff1', { gradeId: 'yldiz-lgs-fen', gradeLevel: 8, hasTeachingAssignment: true, name: 'fen bilimleri' });
  const fallback = subject('69d18b53a4bbbb67acbedaa4', { gradeId: actual.gradeId, gradeLevel: 8, approvedTopicCount: 7 });
  assert.deepEqual(atlasDisplaySubjects([fallback, actual]), [actual]);
  assert.equal(actual.approvedTopicCount, 0, 'display grouping must not borrow another subject approval');
});
check('all real assigned sources are preserved, including an unapproved one', () => {
  const a = subject('a', { hasTeachingAssignment: true });
  const b = subject('b', { hasTeachingAssignment: true, approvedTopicCount: 7 });
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a, b]);
});
check('without an assigned source only actually approved existing pairs win over an unbacked alias', () => {
  const approved = subject('approved', { approvedTopicCount: 2 });
  assert.deepEqual(atlasDisplaySubjects([subject('alias'), approved]), [approved]);
});
check('multiple independently approved fallback subject IDs are never merged or remapped', () => {
  const a = subject('a', { approvedTopicCount: 2 }), b = subject('b', { approvedTopicCount: 3 });
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a, b]);
});
check('different real cohorts retain separate English courses, IDs and class labels', () => {
  const a = subject('same-english', { gradeId: 'pusula', name: 'İngilizce', hasTeachingAssignment: true });
  const b = subject('same-english', { gradeId: 'rota', name: 'İngilizce', hasTeachingAssignment: true });
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a, b]);
  const grades = [{ id: 'pusula', level: 6, label: 'Pusula Sınıfı' }, { id: 'rota', level: 6, label: 'Rota Sınıfı' }];
  assert.equal(atlasSubjectClassLabel(a, grades), 'Pusula Sınıfı');
  assert.equal(atlasSubjectClassLabel(b, grades), 'Rota Sınıfı');
});
check('different levels and genuinely different subject titles are not collapsed', () => {
  const a = subject('a'), b = subject('b', { gradeLevel: 8 }), c = subject('c', { name: 'Fen Bilimleri (LGS)' });
  assert.deepEqual(atlasDisplaySubjects([a, b, c]), [a, b, c]);
});
check('Turkish casing, whitespace and invisible formatting do not create a second visible alias', () => {
  const a = subject('a', { name: 'İngilizce', hasTeachingAssignment: true });
  const b = subject('b', { name: ' İNGİLİZCE\u200b ' });
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a]);
});
check('legacy responses without assignment evidence stay compatible rather than guessing course ownership', () => {
  const a = subject('a', { hasTeachingAssignment: undefined, approvedTopicCount: 2 });
  const b = subject('b', { hasTeachingAssignment: undefined });
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a, b]);
});
check('without assignment or approval evidence no arbitrary canonical ID is invented', () => {
  const a = subject('a'), b = subject('b');
  assert.deepEqual(atlasDisplaySubjects([a, b]), [a, b]);
});
check('repeated exact pairs do not duplicate options and input objects are never mutated', () => {
  const a = Object.freeze(subject('a', { hasTeachingAssignment: true }));
  const input = Object.freeze([a, a]);
  assert.deepEqual(atlasDisplaySubjects(input), [a]);
});
check('scope parser applies display filtering without adding topics, outcomes, availability or unauthorized grades', () => {
  const rows = [subject('alias'), subject('assigned', { hasTeachingAssignment: true, approvedTopicCount: 7 }), subject('foreign', { gradeId: 'foreign' })];
  const parsed = readAtlasChatScope({ grades: [{ id: 'rota', level: 6, label: 'Rota' }], subjects: rows, topics: [], availability: 'approval-required' });
  assert.deepEqual(parsed.subjects.map(row => row.id), ['assigned']);
  assert.equal(parsed.availability, 'approval-required');
  assert.equal('topics' in parsed, false);
  assert.equal('outcomes' in parsed, false);
});
check('fake assignment flag types do not become authoritative booleans', () => {
  const parsed = readAtlasChatScope({ grades: [{ id: 'rota', level: 6, label: 'Rota' }], subjects: [subject('a', { hasTeachingAssignment: 'true' })] });
  assert.equal(parsed.subjects[0].hasTeachingAssignment, undefined);
});
check('large approved catalogues preserve selection-required instead of claiming missing curriculum approval', () => {
  const parsed = readAtlasChatScope({ grades: [{ id: 'rota', level: 6, label: 'Rota' }], subjects: [subject('a', { hasTeachingAssignment: true })], topics: [], availability: 'selection-required' });
  assert.equal(parsed.availability, 'selection-required');
  assert.equal(parsed.subjects[0].id, 'a');
});
check('the actual pending-scope greeting starter is accepted by the strict offline backend grammar', () => {
  const ts = apiRequire('typescript');
  const { atlasFixedGreeting } = require(path.join(root, 'apps/api/src/atlas-ai/atlas-ai.greeting.ts'));
  const file = path.join(root, 'apps/web/src/components/atlas-ai/atlas-ai-workspace.tsx');
  const tree = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let prompt;
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const values = Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).filter(property => ts.isStringLiteral(property.initializer))
        .map(property => [property.name.getText(tree), property.initializer.text]));
      if (values.title === 'Merhaba Atlas') prompt = values.prompt;
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(prompt, 'pending greeting starter missing');
  assert.ok(atlasFixedGreeting({ message: prompt }), 'pending greeting must work without curriculum or provider calls');
});
console.log(JSON.stringify({ passed, databaseWrites: 0, providerCalls: 0 }));
