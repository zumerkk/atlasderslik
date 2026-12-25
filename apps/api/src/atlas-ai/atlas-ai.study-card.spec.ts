import { atlasStudyCard, atlasStudyExcerpt } from './atlas-ai.study-card';
import type { AtlasCurriculumTopic } from './atlas-ai.curriculum.service';

const topic: AtlasCurriculumTopic = {
  id: 'topic', name: 'Sayılar', subjectId: 'subject', subject: 'Matematik', unit: 'Sayılar', gradeId: 'class', gradeLevel: 6,
  version: 'TEST_ONLY', program: 'TYMM', sourceUrl: 'https://tymm.meb.gov.tr/test-only', sourceTitle: 'TEST_ONLY kaynak', sourceLocator: 'Ünite 1',
  outcomes: [{ id: 'entry:0', topicId: 'topic', code: 'TEST.1', text: 'Bir doğal sayının asal çarpanlarını belirler.' }],
};

describe('Approved topic study card display', () => {
  it('quotes the approved text and codes without fabricating a solution or performance', () => {
    const reply = atlasStudyCard({ ...topic, outcomes: [...topic.outcomes, { ...topic.outcomes[0], id: 'entry:1', code: 'TEST.2' }] }, '2026-2027');
    expect(reply).toContain('TEST.1, TEST.2');
    expect(reply).toContain(`> ${topic.outcomes[0].text}`);
    expect(reply).toContain('kendi cümlenle yaz');
    expect(reply).not.toMatch(/84|2²|başarı|%/);
    expect(reply).toContain('[Resmî belgenin tamamını aç](<https://tymm.meb.gov.tr/test-only>)');
  });

  it('labels a bounded readable excerpt and does not cut a word or present it as the entire source', () => {
    const text = 'İlk resmî cümle. ' + 'İlgili öğrenme sürecini açıklayan bir cümle. '.repeat(40);
    const excerpt = atlasStudyExcerpt(text);
    expect(excerpt.length).toBeLessThanOrEqual(901);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(text.replace(/\s+/g, ' ').startsWith(excerpt.slice(0, -1))).toBe(true);
    const reply = atlasStudyCard({ ...topic, outcomes: [{ ...topic.outcomes[0], text }] }, '2026-2027');
    expect(reply).toContain('Resmî metinden alıntı');
    expect(reply).toContain('kaynak belgedeki süreçler ve kapsam açıklamalarıyla birlikte');
  });

  it('escapes source markup instead of creating extra links or HTML from reviewed labels', () => {
    const reply = atlasStudyCard({ ...topic, name: '[untrusted](https://example.invalid)', sourceTitle: '<iframe>' }, '2026-2027');
    expect(reply).toContain('&#91;untrusted&#93;&#40;https://example.invalid&#41;');
    expect(reply).toContain('&#60;iframe&#62;');
    expect(reply).not.toContain('<iframe>');
    expect(reply).not.toContain('\\[');
    expect(reply).not.toContain('\\(');
  });
});
