import { describe, expect, it } from 'vitest';
import {
  HEALTH_QUESTIONS,
  formatHealthAnswer,
  validateHealthDeclaration,
} from './domain';

const answeredNo = Object.fromEntries(
  HEALTH_QUESTIONS.map(({ code }) => [code, false]),
);

describe('health declaration', () => {
  it('requires explicit answers and a truthful confirmation', () => {
    const errors = validateHealthDeclaration({}, false);
    expect(Object.keys(errors)).toContain(HEALTH_QUESTIONS[0]!.code);
    expect(errors.DONATION_COUNT).toBeDefined();
    expect(errors.confirmed).toBeDefined();
    expect(formatHealthAnswer(undefined)).toBe('Chưa khai báo');
  });

  it('requires the last donation date only after a previous donation', () => {
    expect(validateHealthDeclaration({ ...answeredNo, DONATION_COUNT: 0 }, true)).toEqual({});
    expect(validateHealthDeclaration({ ...answeredNo, DONATION_COUNT: 1 }, true).LAST_DONATION_DATE).toBeDefined();
    expect(validateHealthDeclaration({ ...answeredNo, DONATION_COUNT: 1, LAST_DONATION_DATE: '2025-02-30' }, true).LAST_DONATION_DATE).toBeDefined();
  });

  it('requires details for a recent illness or medication', () => {
    const errors = validateHealthDeclaration({
      ...answeredNo,
      DONATION_COUNT: 0,
      MEDICATION_LAST_WEEK: true,
    }, true);
    expect(errors.LAST_WEEK_DETAILS).toBeDefined();
    expect(validateHealthDeclaration({
      ...answeredNo,
      DONATION_COUNT: 0,
      MEDICATION_LAST_WEEK: true,
      LAST_WEEK_DETAILS: 'Thuốc đang dùng',
    }, true)).toEqual({});
  });
});
