import { ConfigService } from '@nestjs/config';
import { Connection } from 'mongoose';
import { OpenAiBudgetException, OpenAiBudgetService } from './openai-budget.service';

describe('OpenAI budget reconciliation', () => {
  it.each([
    ['limit', 429, 'ATLAS_AI_BUDGET_LIMIT'],
    ['unavailable', 503, 'ATLAS_AI_BUDGET_UNAVAILABLE'],
  ] as const)('identifies a budget failure (%s) separately from request throttling', (reason, status, code) => {
    const error = new OpenAiBudgetException(reason);
    expect(error.getStatus()).toBe(status);
    expect(error.getResponse()).toMatchObject({ code, message: expect.any(String) });
  });

  const updateOne = jest.fn();
  const findOne = jest.fn();
  const collection = jest.fn(() => ({ updateOne, findOne }));
  const service = () => new OpenAiBudgetService({ db: { collection } } as unknown as Connection, new ConfigService());

  beforeEach(() => {
    updateOne.mockReset().mockResolvedValue({ matchedCount: 1 });
    findOne.mockReset();
    collection.mockClear();
  });

  it('releases a confirmed zero-cost reservation without changing requests or the allowance window', async () => {
    await service().settle(35_000, 0);
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(updateOne).toHaveBeenCalledWith(
      { _id: 'atlas-openai-trial', reservedMicros: { $gte: 35_000 } },
      { $inc: { reservedMicros: -35_000 } },
      { writeConcern: { w: 'majority' }, maxTimeMS: 5000 },
    );
  });

  it.each([
    [0, 0], [-1, 0], [1.5, 0], [Number.NaN, 0], [Number.MAX_SAFE_INTEGER + 1, 0],
    [10, -1], [10, 0.5], [10, Number.NaN], [10, Number.MAX_SAFE_INTEGER + 1],
  ])('does not change the ledger for invalid settlement amounts (%p, %p)', async (reserved, measured) => {
    await service().settle(reserved, measured);
    expect(collection).not.toHaveBeenCalled();
  });

  it('does not upsert or override a ledger that cannot cover the reservation', async () => {
    updateOne.mockResolvedValueOnce({ matchedCount: 0 });
    await service().settle(100, 0);
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(updateOne.mock.calls[0][0].reservedMicros).toEqual({ $gte: 100 });
    expect(updateOne.mock.calls[0][2]).not.toHaveProperty('upsert');
  });

  it('keeps accounting conservative when reconciliation cannot reach the ledger', async () => {
    updateOne.mockRejectedValueOnce(new Error('unavailable'));
    await expect(service().settle(35_000, 0)).resolves.toBeUndefined();
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(findOne).not.toHaveBeenCalled();
  });
});
