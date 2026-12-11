import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AtlasCurriculumDraftDto } from './atlas-ai.curriculum.dto';
import { ATLAS_OUTCOME_TEXT_MAX, ATLAS_SOURCE_CONTEXT_MAX } from './atlas-ai.curriculum-limits';

const fixture = () => ({
  topicId: '507f1f77bcf86cd799439011', gradeId: '507f1f77bcf86cd799439012', schoolYear: '2026-2027',
  version: '2025/45', program: 'TYMM', sourceUrl: 'https://tymm.meb.gov.tr/program',
  sourceTitle: 'Official English fixture', sourceLocator: 'Theme 1',
  sourceContext: 'c'.repeat(ATLAS_SOURCE_CONTEXT_MAX), outcomes: [{ code: 'ENG.6.1.G1', text: 't'.repeat(ATLAS_OUTCOME_TEXT_MAX) }],
});

describe('Complete official curriculum DTO bounds', () => {
  it('accepts the complete bounded outcome process and common source context without truncation', async () => {
    const dto = plainToInstance(AtlasCurriculumDraftDto, fixture());
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.sourceContext).toHaveLength(ATLAS_SOURCE_CONTEXT_MAX);
    expect(dto.outcomes[0].text).toHaveLength(ATLAS_OUTCOME_TEXT_MAX);
  });
  it.each(['outcome', 'context'])('rejects an oversized %s instead of silently shortening it', async part => {
    const data = fixture();
    if (part === 'outcome') data.outcomes[0].text += 'x'; else data.sourceContext += 'x';
    expect((await validate(plainToInstance(AtlasCurriculumDraftDto, data))).length).toBeGreaterThan(0);
  });
  it('keeps the existing forty-outcome batch ceiling', async () => {
    const data = fixture();
    data.outcomes = Array.from({ length: 41 }, (_, i) => ({ code: `OFFICIAL.${i}`, text: 'Official process.' }));
    expect((await validate(plainToInstance(AtlasCurriculumDraftDto, data))).length).toBeGreaterThan(0);
  });
});
