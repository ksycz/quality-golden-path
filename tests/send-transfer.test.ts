// Sending transfers from the transfer page through one day.
// Expected amounts and outcomes come from requirements/daily-transfer-limit.md (default limit €5,000.00)
// and requirements/transfer-maximum.md (at most €10,000.00 in one transfer).
// A repeated transfer: requirements/idempotent-transfers.md (REQ-TL-9).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createDayLedger, type DayLedger } from "../src/day-ledger";
import { formatEuros } from "../src/euros";
import { createIdempotencyKeys, type IdempotencyKeys } from "../src/idempotency-keys";
import { leftToday, sendTransfer, sendTransferOnce, type SendResult } from "../src/send-transfer";

const newDay = () => createDayLedger();

describe("a customer sends transfers through the day", () => {
  describe("RISK-TL-BOUNDARY · REQ-TL-1", () => {
    it("two transfers that reach the limit exactly are both sent", () => {
      const ledger = newDay();
      expect(sendTransfer(ledger, "ana", "3000.00")).toEqual({
        status: "approved",
        remainingTodayCents: 200_000,
        leftToday: "€2,000.00",
        message: "Sent €3,000.00. You can send €2,000.00 more today.",
      });
      expect(sendTransfer(ledger, "ana", "2000")).toMatchObject({
        status: "approved",
        leftToday: "€0.00",
      });
      expect(ledger.sentToday("ana")).toBe(500_000);
    });
  });

  describe("RISK-TL-PARTIAL · REQ-TL-2", () => {
    it("one cent over is not sent at all, and what is left stays the same", () => {
      const ledger = newDay();
      sendTransfer(ledger, "ana", "4999.99");
      expect(sendTransfer(ledger, "ana", "0.02")).toEqual({
        status: "rejected",
        reason: "LIMIT_EXCEEDED",
        remainingTodayCents: 1,
        leftToday: "€0.01",
        message:
          "Not sent: this would go over your daily limit. You can send €0.01 more today.",
      });
      expect(ledger.sentToday("ana")).toBe(499_999);
    });
  });

  describe("RISK-TL-INVALID · REQ-TL-3", () => {
    it.each(["0", "-5", "12.345", "ten"])(
      '"%s" is not sent and uses none of the limit',
      (text) => {
        const ledger = newDay();
        sendTransfer(ledger, "ana", "1000");
        expect(sendTransfer(ledger, "ana", text)).toEqual({
          status: "rejected",
          reason: "INVALID_AMOUNT",
          remainingTodayCents: 400_000,
          leftToday: "€4,000.00",
          message: "Not sent: enter an amount in euros, like 25.00.",
        });
        expect(ledger.sentToday("ana")).toBe(100_000);
      },
    );
  });

  it("each customer has their own day total", () => {
    const ledger = newDay();
    sendTransfer(ledger, "ana", "5000");
    expect(sendTransfer(ledger, "ben", "5000")).toMatchObject({
      status: "approved",
    });
  });
});

describe("RISK-TL-REMAINING · REQ-TL-4: what is left today, before sending", () => {
  it("is the whole limit for a customer who has sent nothing", () => {
    expect(leftToday(newDay(), "ana")).toBe("€5,000.00");
  });

  it("goes down by each transfer sent", () => {
    const ledger = newDay();
    sendTransfer(ledger, "ana", "1250.50");
    expect(leftToday(ledger, "ana")).toBe("€3,749.50");
  });
});

describe("RISK-TL-MAX · REQ-TL-7: one transfer is at most €10,000", () => {
  it("tells the customer the most they can send in one transfer", () => {
    const ledger = newDay();
    expect(sendTransfer(ledger, "ana", "10000.01")).toEqual({
      status: "rejected",
      reason: "AMOUNT_TOO_LARGE",
      remainingTodayCents: 500_000,
      leftToday: "€5,000.00",
      message: "Not sent: the most you can send in one transfer is €10,000.00.",
    });
    expect(ledger.sentToday("ana")).toBe(0);
  });
});

// Expected answers come from the examples table in requirements/idempotent-transfers.md.
describe("RISK-TL-DUPLICATE · REQ-TL-9: a repeated transfer is sent once", () => {
  const newKeys = () => createIdempotencyKeys<SendResult>();

  it("a repeat with the same key and the same amount gets the first answer and uses none of the limit", () => {
    const ledger = newDay();
    const keys = newKeys();
    const first = sendTransferOnce(ledger, keys, "k1", "ana", "4000.00");
    expect(first).toEqual({
      status: "approved",
      remainingTodayCents: 100_000,
      leftToday: "€1,000.00",
      message: "Sent €4,000.00. You can send €1,000.00 more today.",
    });
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "4000.00")).toEqual(first);
    expect(ledger.sentToday("ana")).toBe(400_000);
  });

  it("the same key with a different amount is refused and nothing is sent", () => {
    const ledger = newDay();
    const keys = newKeys();
    sendTransferOnce(ledger, keys, "k1", "ana", "4000.00");
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "1.00")).toBe("KEY_REUSED");
    expect(ledger.sentToday("ana")).toBe(400_000);
  });

  it("the same amount written another way (4000 then 4000.00) is the same transfer: first answer, no more limit used", () => {
    const ledger = newDay();
    const keys = newKeys();
    const first = sendTransferOnce(ledger, keys, "k1", "ana", "4000");
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "4000.00")).toEqual(first);
    expect(ledger.sentToday("ana")).toBe(400_000);
  });

  it("one cent more under the same key (4000 then 4000.01) is refused and nothing is sent", () => {
    const ledger = newDay();
    const keys = newKeys();
    sendTransferOnce(ledger, keys, "k1", "ana", "4000");
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "4000.01")).toBe("KEY_REUSED");
    expect(ledger.sentToday("ana")).toBe(400_000);
  });

  it("text that is not an amount is compared as typed", () => {
    const ledger = newDay();
    const keys = newKeys();
    const first = sendTransferOnce(ledger, keys, "k1", "ana", "ten");
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "ten")).toEqual(first);
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "eleven")).toBe("KEY_REUSED");
  });

  it("the same key for a different customer is refused and nothing is sent", () => {
    const ledger = newDay();
    const keys = newKeys();
    sendTransferOnce(ledger, keys, "k1", "ana", "4000.00");
    expect(sendTransferOnce(ledger, keys, "k1", "ben", "4000.00")).toBe("KEY_REUSED");
    expect(ledger.sentToday("ben")).toBe(0);
  });

  it("different keys are two transfers, both sent", () => {
    const ledger = newDay();
    const keys = newKeys();
    sendTransferOnce(ledger, keys, "k1", "ana", "4000.00");
    expect(sendTransferOnce(ledger, keys, "k2", "ana", "1000.00")).toMatchObject({
      status: "approved",
      leftToday: "€0.00",
    });
    expect(ledger.sentToday("ana")).toBe(500_000);
  });

  it("a rejected transfer's answer is repeated too, and still nothing is sent", () => {
    const ledger = newDay();
    const keys = newKeys();
    const first = sendTransferOnce(ledger, keys, "k1", "ana", "5000.01");
    expect(first).toMatchObject({ status: "rejected", reason: "LIMIT_EXCEEDED" });
    expect(sendTransferOnce(ledger, keys, "k1", "ana", "5000.01")).toEqual(first);
    expect(ledger.sentToday("ana")).toBe(0);
  });
});

describe("RISK-TL-DUPLICATE · REQ-TL-9: rules that hold for any amount", () => {
  // Any amount within the default €5,000.00 limit, so the first transfer is always approved.
  const anyAmount = fc.integer({ min: 1, max: 500_000 });
  const anyRepeats = fc.integer({ min: 2, max: 5 });

  it("any approved transfer repeated with one key uses the limit once", () => {
    fc.assert(
      fc.property(anyAmount, anyRepeats, (cents, repeats) => {
        const ledger = createDayLedger();
        const keys = createIdempotencyKeys<SendResult>();
        const text = formatEuros(cents).replace(/[€,]/g, "");
        for (let i = 0; i < repeats; i++) sendTransferOnce(ledger, keys, "k1", "ana", text);
        expect(ledger.sentToday("ana")).toBe(cents);
      }),
    );
  });

  it("the same amount under different keys is sent each time while the limit allows", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 250_000 }), (cents) => {
        const ledger = createDayLedger();
        const keys = createIdempotencyKeys<SendResult>();
        const text = formatEuros(cents).replace(/[€,]/g, "");
        sendTransferOnce(ledger, keys, "k1", "ana", text);
        sendTransferOnce(ledger, keys, "k2", "ana", text);
        expect(ledger.sentToday("ana")).toBe(2 * cents);
      }),
    );
  });
});

// A model-based property for REQ-TL-9: fast-check builds random sequences of requests and runs each one against
// the real code and a model of what the requirement says. The model holds only what REQ-TL-9 talks about: each
// key's first body (the amount in cents) and first answer, and what was sent today. It does not decide the limit.
type KeyModel = { kept: Map<string, { cents: number; answer: SendResult }>; sentCents: number };
type KeyReal = { ledger: DayLedger; keys: IdempotencyKeys<SendResult> };

class SendWithKey implements fc.Command<KeyModel, KeyReal> {
  readonly key: string;
  readonly cents: number;
  readonly written: "with cents" | "whole euros";
  constructor(key: string, cents: number, written: "with cents" | "whole euros") {
    this.key = key;
    this.cents = cents;
    this.written = written;
  }

  check = () => true; // a request can arrive in any state

  run(model: KeyModel, real: KeyReal): void {
    // The same amount can be written "4000" or "4000.00": REQ-TL-9 compares it in cents.
    const withCents = formatEuros(this.cents).replace(/[€,]/g, "");
    const amount = this.written === "whole euros" && this.cents % 100 === 0 ? withCents.slice(0, -3) : withCents;
    const answer = sendTransferOnce(real.ledger, real.keys, this.key, "ana", amount);
    const kept = model.kept.get(this.key);
    if (kept === undefined) {
      // unused key → decided
      expect(answer).not.toBe("KEY_REUSED");
      const first = answer as SendResult;
      model.kept.set(this.key, { cents: this.cents, answer: first });
      if (first.status === "approved") model.sentCents += this.cents;
    } else if (kept.cents === this.cents) {
      expect(answer).toEqual(kept.answer); // decided, same body: the first answer
    } else {
      expect(answer).toBe("KEY_REUSED"); // decided, different body: refused
    }
    expect(real.ledger.sentToday("ana")).toBe(model.sentCents);
  }

  toString = () => `send(${this.key}, ${this.cents}, ${this.written})`;
}

describe("RISK-TL-DUPLICATE · REQ-TL-9: any sequence of requests follows the key's states", () => {
  it("each key is decided once, a repeat gets the first answer, a different body is refused and nothing is sent", () => {
    // A few keys and amounts, so keys come back often. 400,000 and 400,001 cents differ by one cent: the "same body" boundary.
    const send = fc
      .tuple(
        fc.constantFrom("k1", "k2", "k3"),
        fc.constantFrom(100, 100_000, 400_000, 400_001),
        fc.constantFrom("with cents" as const, "whole euros" as const),
      )
      .map(([key, cents, written]) => new SendWithKey(key, cents, written));
    fc.assert(
      fc.property(fc.commands([send]), (commands) => {
        fc.modelRun(
          () => ({
            model: { kept: new Map(), sentCents: 0 },
            real: { ledger: createDayLedger(), keys: createIdempotencyKeys<SendResult>() },
          }),
          commands,
        );
      }),
    );
  });
});

// The wording isn't in requirements/payment-reference.md, so these only check the message is about the reference,
// not the amount message a bad reference would otherwise fall through to.
describe('RISK-TL-REFERENCE-CHARS, RISK-TL-REFERENCE-LENGTH · REQ-TL-12, REQ-TL-13: a reference rejection tells the customer it is the reference', () => {
  it.each`
    reason                           | reference
    ${'REFERENCE_INVALID_CHARACTER'} | ${'INV_1'}
    ${'REFERENCE_TOO_LONG'}          | ${'A'.repeat(141)}
  `('$reason names the reference', ({ reason, reference }) => {
    const answer = sendTransfer(createDayLedger(), 'ana', '100.00', reference);

    expect(answer).toMatchObject({ status: 'rejected', reason });
    expect(answer.message).toMatch(/^Not sent: the reference /);
  });
});
