// Example-based tests for the daily transfer limit.
// Every expected value comes from requirements/daily-transfer-limit.md and requirements/transfer-maximum.md,
// never from running the code.
import { describe, expect, it } from 'vitest';
import { DEFAULT_DAILY_LIMIT_CENTS, decideTransfer } from '../src/transfer-limit';
import { eur } from './money';

// Each describe names the requirement it proves (requirements/), and the risk (risks.yml) where the
// requirement has one: REQ-TL-5 and REQ-TL-8 have none. All amounts are in euros via eur().

describe('RISK-TL-BOUNDARY, RISK-TL-PARTIAL, RISK-TL-INVALID, RISK-TL-REMAINING · REQ-TL-1, REQ-TL-2, REQ-TL-3, REQ-TL-4: the examples table from the requirement', () => {
  // Default limit: 5,000.00 EUR. The requirement file's rows in its order, except the last
  // (5,000.00 sent, -1.00): the RISK-TL-INVALID · REQ-TL-3 describe below tests it, in
  // 'gives INVALID_AMOUNT, not LIMIT_EXCEEDED, for an invalid amount when nothing is left today'.
  // it.each with a table: every row becomes its own test, and $sentToday, $amount… in the
  // test name are replaced by that row's values, so a failure says exactly which row broke.
  it.each`
    sentToday  | amount     | result              | leftToday
    ${0}       | ${5000}    | ${'approved'}       | ${0}
    ${0}       | ${5000.01} | ${'LIMIT_EXCEEDED'} | ${5000}
    ${4999.99} | ${0.01}    | ${'approved'}       | ${0}
    ${4999.99} | ${0.02}    | ${'LIMIT_EXCEEDED'} | ${0.01}
    ${1000}    | ${0}       | ${'INVALID_AMOUNT'} | ${4000}
  `('sent €$sentToday today, sends €$amount → $result, €$leftToday left', ({ sentToday, amount, result, leftToday }) => {
    const decision = decideTransfer({ sentTodayCents: eur(sentToday), amountCents: eur(amount) });

    expect(decision.status === 'approved' ? 'approved' : decision.reason).toBe(result);
    expect(decision.remainingTodayCents).toBe(eur(leftToday));
  });
});

// One cent under the limit, the third side of the boundary next to the table's "exactly at" and "one cent over"
// rows. Not a row of the requirement's examples table, so it is kept out of the table test above.
describe('RISK-TL-BOUNDARY · REQ-TL-1: one cent under the limit is approved', () => {
  it('approves €4,999.99 when nothing was sent before, with €0.01 left', () => {
    const decision = decideTransfer({ sentTodayCents: 0, amountCents: eur(4999.99) });

    expect(decision).toEqual({ status: 'approved', remainingTodayCents: eur(0.01) });
  });
});

describe('RISK-TL-PARTIAL · REQ-TL-2: nothing goes through once the limit is used up', () => {
  it('rejects even one cent when €5,000 has already been sent', () => {
    const decision = decideTransfer({ sentTodayCents: eur(5000), amountCents: eur(0.01) });

    expect(decision).toEqual({ status: 'rejected', reason: 'LIMIT_EXCEEDED', remainingTodayCents: 0 });
  });
});

describe('RISK-TL-INVALID · REQ-TL-3: only a positive whole number of cents is a valid amount', () => {
  it.each([
    ['zero', 0],
    ['negative', -100],
    ['half a cent', 10.5],
    ['not a number', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('rejects an amount that is %s', (_label, amountCents) => {
    const decision = decideTransfer({ sentTodayCents: eur(1000), amountCents });

    expect(decision).toEqual({ status: 'rejected', reason: 'INVALID_AMOUNT', remainingTodayCents: eur(4000) });
  });

  it('gives INVALID_AMOUNT, not LIMIT_EXCEEDED, for an invalid amount when nothing is left today', () => {
    const decision = decideTransfer({ sentTodayCents: eur(5000), amountCents: eur(-1) });

    expect(decision).toEqual({ status: 'rejected', reason: 'INVALID_AMOUNT', remainingTodayCents: 0 });
  });
});

describe('RISK-TL-REMAINING · REQ-TL-4: what is left is never negative', () => {
  it('shows €0 left, not minus, when the limit was lowered below what was already sent', () => {
    const decision = decideTransfer({ dailyLimitCents: eur(2000), sentTodayCents: eur(3000), amountCents: eur(0.01) });

    expect(decision.remainingTodayCents).toBe(0);
  });
});

describe('REQ-TL-5: default and custom limits', () => {
  it('uses €5,000 as the default limit', () => {
    expect(DEFAULT_DAILY_LIMIT_CENTS).toBe(eur(5000));
  });

  it('allows exactly a custom €1,000 limit, and not one cent more', () => {
    const limit = { dailyLimitCents: eur(1000), sentTodayCents: 0 };

    expect(decideTransfer({ ...limit, amountCents: eur(1000) }).status).toBe('approved');
    expect(decideTransfer({ ...limit, amountCents: eur(1000.01) }).status).toBe('rejected');
  });

  it('rejects everything when the limit is €0', () => {
    const decision = decideTransfer({ dailyLimitCents: 0, sentTodayCents: 0, amountCents: eur(0.01) });

    expect(decision).toEqual({ status: 'rejected', reason: 'LIMIT_EXCEEDED', remainingTodayCents: 0 });
  });

});

describe('REQ-TL-8: a bad limit or day total is a system error, not a customer decision', () => {
  it.each([
    ['a negative limit', { dailyLimitCents: -1, sentTodayCents: 0 }],
    ['a limit with half a cent', { dailyLimitCents: 10.5, sentTodayCents: 0 }],
    ['a negative total sent today', { dailyLimitCents: eur(5000), sentTodayCents: -1 }],
    ['a total sent today with half a cent', { dailyLimitCents: eur(5000), sentTodayCents: 0.5 }],
  ])('throws on %s', (_label, setup) => {
    expect(() => decideTransfer({ ...setup, amountCents: eur(1) })).toThrow(RangeError);
  });
});

describe('RISK-TL-MAX · REQ-TL-7: one transfer is at most €10,000', () => {
  const roomy = { dailyLimitCents: eur(20000), sentTodayCents: 0 };

  it('allows exactly €10,000 when the daily limit has room', () => {
    expect(decideTransfer({ ...roomy, amountCents: eur(10000) })).toEqual({ status: 'approved', remainingTodayCents: eur(10000) });
  });

  it('allows €9,999.99, one cent under the maximum', () => {
    expect(decideTransfer({ ...roomy, amountCents: eur(9999.99) })).toEqual({ status: 'approved', remainingTodayCents: eur(10000.01) });
  });

  it('rejects €10,000.01 as too large, and leaves what is left unchanged', () => {
    expect(decideTransfer({ ...roomy, amountCents: eur(10000.01) })).toEqual({
      status: 'rejected',
      reason: 'AMOUNT_TOO_LARGE',
      remainingTodayCents: eur(20000),
    });
  });

  it('gives AMOUNT_TOO_LARGE, not LIMIT_EXCEEDED, when the amount is also over the daily limit', () => {
    expect(decideTransfer({ sentTodayCents: 0, amountCents: eur(10000.01) })).toEqual({
      status: 'rejected',
      reason: 'AMOUNT_TOO_LARGE',
      remainingTodayCents: eur(5000),
    });
  });

  it('rejects a whole amount too large to count exactly as too large', () => {
    expect(decideTransfer({ ...roomy, amountCents: Number.MAX_SAFE_INTEGER + 1 })).toMatchObject({ reason: 'AMOUNT_TOO_LARGE' });
  });

  it('gives INVALID_AMOUNT, not AMOUNT_TOO_LARGE, for a fractional amount over the maximum', () => {
    expect(decideTransfer({ ...roomy, amountCents: eur(10000.01) + 0.5 })).toMatchObject({ reason: 'INVALID_AMOUNT' });
  });
});
