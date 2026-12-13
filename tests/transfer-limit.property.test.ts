import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decideTransfer } from '../src/transfer-limit';
import { eur } from './money';

// Property-based tests: instead of picking examples, we state a rule that must hold
// for ANY amounts. fast-check tries random combinations (100 per rule on the PR gate, with a
// fixed seed, and many more each night with a random one: see tests/fast-check.setup.ts),
// leaning towards edges like 0, and if one breaks the rule, shrinks it to the smallest failing example.
// Expected answers come from how each case is built, following the requirement, never from the code's formula.

/** The most one transfer may be: €10,000.00, from requirements/transfer-maximum.md (REQ-TL-7). */
const MAX_TRANSFER = eur(10_000);

/** Any whole number of cents from €0 to €100,000. */
const anyCents = fc.integer({ min: 0, max: 10_000_000 });
/** Any valid transfer amount: from one cent to the €10,000 maximum for one transfer (REQ-TL-7). */
const anyAmount = fc.integer({ min: 1, max: MAX_TRANSFER });
/** Any whole amount over the maximum for one transfer, up to the largest JavaScript can count exactly. */
const anyTooLarge = fc.integer({ min: MAX_TRANSFER + 1, max: Number.MAX_SAFE_INTEGER });

describe('rules that hold for any amounts', () => {
  describe('RISK-TL-BOUNDARY · REQ-TL-1: reaching the limit exactly is allowed, one cent more is not', () => {
    // Each case is built on one side of the limit, so the answer is known before asking the code.
    // Two properties, so each side gets its full runs: in one property, fc.pre on the tight side would also
    // throw away the roomy side's runs.
    it('RISK-TL-BOUNDARY · REQ-TL-1: a transfer is approved when the day total stays within the limit', () => {
      fc.assert(
        fc.property(anyAmount, anyCents, anyCents, (amountCents, sentTodayCents, spareCents) => {
          // A limit with room to spare, 0 cents spare included.
          const roomy = { amountCents, sentTodayCents, dailyLimitCents: sentTodayCents + amountCents + spareCents };
          expect(decideTransfer(roomy).status).toBe('approved');
        }),
      );
    });

    it('RISK-TL-BOUNDARY · REQ-TL-2: a transfer is rejected when the day total would go over the limit', () => {
      fc.assert(
        fc.property(anyAmount, anyCents, fc.integer({ min: 1, max: MAX_TRANSFER }), (amountCents, sentTodayCents, shortCents) => {
          // A limit is zero or more (REQ-TL-5), so it can be short by at most the day's total with this transfer.
          fc.pre(shortCents <= sentTodayCents + amountCents);
          const tight = { amountCents, sentTodayCents, dailyLimitCents: sentTodayCents + amountCents - shortCents };
          expect(decideTransfer(tight)).toMatchObject({ status: 'rejected', reason: 'LIMIT_EXCEEDED' });
        }),
      );
    });

    // Random amounts almost never add up to exactly the limit, so the rule above rarely meets its boundary.
    // This one builds the boundary on purpose: send exactly what is left, then one cent more.
    it('RISK-TL-BOUNDARY · REQ-TL-1/2: exactly what is left today is approved, and one cent more is rejected', () => {
      fc.assert(
        fc.property(anyCents, anyAmount, (sentTodayCents, leftCents) => {
          const dailyLimitCents = sentTodayCents + leftCents;

          expect(decideTransfer({ amountCents: leftCents, sentTodayCents, dailyLimitCents }).status).toBe('approved');
          expect(decideTransfer({ amountCents: leftCents + 1, sentTodayCents, dailyLimitCents }).status).toBe('rejected');
        }),
      );
    });
  });

  it('RISK-TL-PARTIAL · REQ-TL-2/4: what is left goes down by exactly the amount sent, or not at all if rejected', () => {
    fc.assert(
      fc.property(anyAmount, anyCents, anyCents, (amountCents, sentTodayCents, leftBeforeCents) => {
        // Build the limit from what is left, so what is left before this transfer is known without asking the code.
        const decision = decideTransfer({ amountCents, sentTodayCents, dailyLimitCents: sentTodayCents + leftBeforeCents });

        // REQ-TL-4: after the transfer if approved, unchanged if rejected.
        const spent = decision.status === 'approved' ? amountCents : 0;
        expect(decision.remainingTodayCents).toBe(leftBeforeCents - spent);
      }),
    );
  });

  describe('RISK-TL-MAX · REQ-TL-7: one transfer is at most €10,000', () => {
    it('rejects any amount over the maximum as too large, whatever the limit and the day total', () => {
      fc.assert(
        fc.property(anyTooLarge, anyCents, anyCents, (amountCents, sentTodayCents, dailyLimitCents) => {
          const decision = decideTransfer({ amountCents, sentTodayCents, dailyLimitCents });

          expect(decision).toMatchObject({ status: 'rejected', reason: 'AMOUNT_TOO_LARGE' });
        }),
      );
    });
  });

  it('RISK-TL-REMAINING · REQ-TL-4: what is left is never negative', () => {
    fc.assert(
      fc.property(anyAmount, anyCents, anyCents, (amountCents, sentTodayCents, dailyLimitCents) => {
        const decision = decideTransfer({ amountCents, sentTodayCents, dailyLimitCents });

        expect(decision.remainingTodayCents).toBeGreaterThanOrEqual(0);
      }),
    );
  });
});
