import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { GamificationService } from './gamification.service';
import { AiController } from './ai.controller';

const query = (value: any) => ({ lean: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue(value) });
const studentId = '507f1f77bcf86cd799439011';
const fixtureScope = () => ({ schoolYear: '2026-2027', studentId, grades: [{ id: 'class-1', level: 8, label: 'A' }], topics: [{ id: 'topic-1', name: 'Üslü ifadeler', subject: 'Matematik', gradeId: 'class-1', outcomes: [{ id: 'entry:0', code: 'TEST.1', text: 'Üslü ifadeleri hesaplar.' }] }], outcomes: [{ id: 'entry:0', code: 'TEST.1', text: 'Üslü ifadeleri hesaplar.' }] });
const question = { questionText: '2³ kaçtır?', options: [{ letter: 'A', text: '2' }, { letter: 'B', text: '4' }, { letter: 'C', text: '8' }, { letter: 'D', text: '16' }], correctLetter: 'C', explanation: '2 × 2 × 2 = 8' };

describe('Legacy AI helpers share curriculum enforcement', () => {
  let ai: any, curriculum: any, challenges: any, progress: any, service: GamificationService;
  beforeEach(() => {
    ai = { chatStructured: jest.fn().mockResolvedValue(question) };
    curriculum = { requirePlanningScope: jest.fn().mockResolvedValue({ studentId, schoolYear: '2026-2027', topics: [{ id: 'topic-1', name: 'Üslü ifadeler', subject: 'Matematik', approvalHash: 'approved' }] }), isPlanningCurrent: jest.fn().mockResolvedValue(true), requireScope: jest.fn().mockResolvedValue(fixtureScope()), requireEducatorScope: jest.fn().mockResolvedValue(fixtureScope()), isCurrent: jest.fn().mockResolvedValue(true), assertRequest: jest.fn().mockResolvedValue({ allowed: true, matchedOutcomeIds: ['entry:0'] }), verifyContent: jest.fn().mockResolvedValue(true) };
    challenges = { findOne: jest.fn(() => query(null)), create: jest.fn(async body => ({ toObject: () => ({ _id: 'q1', ...body }) })) };
    progress = { findOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ challengeLog: [] }) })) };
    service = new GamificationService(progress, challenges, {} as any, {} as any, {} as any, ai, curriculum);
  });
  it('does not generate or serve a static question when curriculum approval is absent', async () => {
    curriculum.requireScope.mockRejectedValue(new BadRequestException('Onay yok'));
    expect(await service.getDailyChallenge(studentId)).toEqual(expect.objectContaining({ available: false, options: [] }));
    expect(ai.chatStructured).not.toHaveBeenCalled();
    expect(challenges.findOne).not.toHaveBeenCalled();
  });
  it('loads only the rotating approved topic before generation and grading instead of an oversized all-course source prompt', async () => {
    curriculum.requireScope.mockImplementation(async (_actor, _student, topicId) => {
      if (!topicId) throw new BadRequestException('oversized all-course prompt');
      return fixtureScope();
    });
    expect(await service.getDailyChallenge(studentId)).toMatchObject({ available: true });
    expect(curriculum.requireScope).toHaveBeenCalledWith(studentId, studentId, 'topic-1');
    expect(curriculum.requirePlanningScope).toHaveBeenCalledWith(studentId, studentId);
    curriculum.requireScope.mockClear();
    await expect(service.answerDailyChallenge(studentId, 'C')).rejects.toThrow('Bugünün sorusu');
    expect(curriculum.requireScope).toHaveBeenCalledWith(studentId, studentId, 'topic-1');
  });
  it('does not persist unchecked generated content or silently fall back', async () => {
    curriculum.verifyContent.mockResolvedValue(false);
    expect(await service.getDailyChallenge(studentId)).toEqual(expect.objectContaining({ available: false }));
    expect(challenges.create).not.toHaveBeenCalled();
  });
  it('separates same-grade questions by exact approved class and outcomes and withholds answers', async () => {
    const first = await service.getDailyChallenge(studentId);
    expect(first).toEqual(expect.objectContaining({ available: true, questionText: '2³ kaçtır?' }));
    expect(first).not.toHaveProperty('correctLetter');
    const firstFilter = challenges.findOne.mock.calls[0][0];
    const nextScope = fixtureScope(); nextScope.topics[0].gradeId = 'class-2';
    curriculum.requireScope.mockResolvedValue(nextScope);
    await service.getDailyChallenge(studentId);
    const secondFilter = challenges.findOne.mock.calls[1][0];
    expect(firstFilter.gradeLevel).toBe(secondFilter.gradeLevel);
    expect(firstFilter.dateKey).not.toBe(secondFilter.dateKey);
    expect(firstFilter.curriculumHash).not.toBe(secondFilter.curriculumHash);
  });
  it('rejects cached unverified questions and revoked approvals before grading or awarding XP', async () => {
    challenges.findOne.mockImplementation(() => query({ ...question, subject: 'Matematik', curriculumHash: 'old', outcomeIds: ['old'] }));
    await expect(service.getDailyChallenge(studentId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    curriculum.requireScope.mockRejectedValue(new BadRequestException('Onay kaldırıldı'));
    challenges.findOne.mockClear();
    await expect(service.answerDailyChallenge(studentId, 'C')).rejects.toThrow('Onay kaldırıldı');
    expect(challenges.findOne).not.toHaveBeenCalled();
    expect(progress.findOne).not.toHaveBeenCalled();
  });
  it('blocks quiz generation before provider invocation on a scope refusal', async () => {
    const controller = new AiController(ai, curriculum);
    curriculum.assertRequest.mockResolvedValue({ allowed: false, reason: 'Müfredat dışında' });
    await expect(controller.generateQuiz({ user: { userId: studentId } }, { topic: 'Üniversite integrali', count: 1 })).rejects.toThrow('Müfredat dışında');
    expect(ai.chatStructured).not.toHaveBeenCalled();
  });
  it('withholds quiz output if the response shape or independent curriculum review fails', async () => {
    const controller = new AiController(ai, curriculum);
    ai.chatStructured.mockResolvedValue({ title: 'Test', questions: [question] });
    curriculum.verifyContent.mockResolvedValue(false);
    await expect(controller.generateQuiz({ user: { userId: studentId } }, { topic: 'Üslü ifadeler', count: 1 })).rejects.toBeInstanceOf(ServiceUnavailableException);
    curriculum.verifyContent.mockResolvedValue(true);
    ai.chatStructured.mockResolvedValue({ title: 'Test', questions: [{ ...question, options: [question.options[0], question.options[0], question.options[0], question.options[0]] }] });
    await expect(controller.generateQuiz({ user: { userId: studentId } }, { topic: 'Üslü ifadeler', count: 1 })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('serves honest deterministic coaching and a 45-minute routine with a large catalog and no provider calls', async () => {
    curriculum.requireScope.mockRejectedValue(new BadRequestException('oversized source payload'));
    curriculum.requirePlanningScope.mockResolvedValue({ studentId, schoolYear: '2026-2027', topics: [
      { id: 'topic-1', gradeId: 'own', name: 'Üslü ifadeler', subject: 'Matematik', approvalHash: 'one' },
      { id: 'topic-2', gradeId: 'own', name: 'Sıvı basıncı', subject: 'Fen Bilimleri', approvalHash: 'two' },
    ] });
    jest.spyOn(service, 'getWeakSpots').mockResolvedValue({ hasData: true, subjects: [
      { subject: 'Yabancı ders / integral', accuracy: 1 }, { subject: '  FEN   BİLİMLERİ ', accuracy: 42 }, { subject: 'Matematik', accuracy: 72 },
    ] } as any);
    jest.spyOn(service, 'getXpSummary').mockResolvedValue({ streak: { current: 3 } } as any);
    const coach = await service.getCoachTip(studentId), plan = await service.getStudyPlan(studentId);
    expect(coach).toMatchObject({ aiGenerated: false, context: { weakest: 'Fen Bilimleri', streak: 3 } });
    expect(coach.tip).toContain('%42'); expect(coach.tip).toContain('Sıvı basıncı');
    expect(plan).toMatchObject({ aiGenerated: false, focusSubjects: ['Fen Bilimleri', 'Matematik'] });
    expect(plan.plan.match(/15 dk/g)).toHaveLength(3);
    expect(JSON.stringify([coach, plan])).not.toContain('integral');
    expect(curriculum.requireScope).not.toHaveBeenCalled(); expect(ai.chatStructured).not.toHaveBeenCalled();
    expect(curriculum.isPlanningCurrent).toHaveBeenCalledTimes(2);
  });
  it('does not invent a weakness without measurements and withholds deterministic suggestions after revocation', async () => {
    jest.spyOn(service, 'getWeakSpots').mockResolvedValue({ hasData: false, subjects: [] } as any);
    jest.spyOn(service, 'getXpSummary').mockResolvedValue({ streak: { current: 0 } } as any);
    const coach = await service.getCoachTip(studentId);
    expect(coach.context.weakest).toBeNull(); expect(coach.tip).toContain('yeterli başarı ölçümü yok');
    curriculum.isPlanningCurrent.mockResolvedValue(false);
    await expect(service.getCoachTip(studentId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.getStudyPlan(studentId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(ai.chatStructured).not.toHaveBeenCalled();
  });
  it('coach and study-plan endpoints cannot bypass missing curriculum approval', async () => {
    curriculum.requirePlanningScope.mockRejectedValue(new BadRequestException('Onay yok'));
    jest.spyOn(service, 'getXpSummary').mockResolvedValue({ streak: { current: 0 } } as any);
    await expect(service.getCoachTip(studentId)).rejects.toThrow('Onay yok');
    await expect(service.getStudyPlan(studentId)).rejects.toThrow('Onay yok');
    expect(ai.chatStructured).not.toHaveBeenCalled();
  });
});
