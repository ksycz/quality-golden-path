// A customer sends a transfer from the transfer page: the amount arrives as typed text,
// the decision comes from decideTransfer, and the answer is worded for the customer.
import type { DayLedger } from './day-ledger.ts';
import { formatEuros, parseEuros } from './euros.ts';
import type { IdempotencyKeys } from './idempotency-keys.ts';
import { decideTransfer, MAX_TRANSFER_CENTS, type TransferDecision } from './transfer-limit.ts';

export type SendResult = TransferDecision & {
  /** What the page shows the customer. */
  message: string;
  /** Today's limit left after this decision, e.g. "€1,250.00" (REQ-TL-4). */
  leftToday: string;
};

/** Decides the transfer and, only when it is approved, adds it to the customer's day total. */
export function sendTransfer(ledger: DayLedger, customer: string, amountText: string, reference: string | null = null): SendResult {
  // Text that isn't a euro amount becomes NaN, which decideTransfer rejects as INVALID_AMOUNT (REQ-TL-3).
  const amountCents = parseEuros(amountText) ?? Number.NaN;
  const decision = decideTransfer({ amountCents, sentTodayCents: ledger.sentToday(customer), reference: reference ?? '' });
  if (decision.status === 'approved') ledger.add(customer, amountCents);

  const leftToday = formatEuros(decision.remainingTodayCents);
  return { ...decision, leftToday, message: messageFor(decision, amountCents, leftToday) };
}

/**
 * Sends a transfer at most once per Idempotency-Key (REQ-TL-9). A repeat with the same customer and amount in cents
 * gets the first answer and uses none of the limit; the same key for anything else is KEY_REUSED, and nothing is sent.
 */
export function sendTransferOnce(
  ledger: DayLedger,
  keys: IdempotencyKeys<SendResult>,
  key: string,
  customer: string,
  amountText: string,
  reference: string | null = null,
): SendResult | 'KEY_REUSED' {
  // The amount is compared in cents, so 4000 and 4000.00 are the same transfer; text that isn't an amount, as typed.
  // The reference is part of the body too (REQ-TL-15); "" and null are the same: none.
  const request = JSON.stringify([customer, parseEuros(amountText) ?? amountText, reference || null]);
  const seen = keys.find(key);
  if (seen) return seen.request === request ? seen.answer : 'KEY_REUSED';
  const answer = sendTransfer(ledger, customer, amountText, reference);
  keys.keep(key, request, answer);
  return answer;
}

/** What is left of today's limit for a customer, before they send anything. */
export function leftToday(ledger: DayLedger, customer: string): string {
  return formatEuros(decideTransfer({ amountCents: 0, sentTodayCents: ledger.sentToday(customer) }).remainingTodayCents);
}

function messageFor(decision: TransferDecision, amountCents: number, leftToday: string): string {
  if (decision.status === 'approved') return `Sent ${formatEuros(amountCents)}. You can send ${leftToday} more today.`;
  if (decision.reason === 'LIMIT_EXCEEDED') return `Not sent: this would go over your daily limit. You can send ${leftToday} more today.`;
  if (decision.reason === 'AMOUNT_TOO_LARGE') return `Not sent: the most you can send in one transfer is ${formatEuros(MAX_TRANSFER_CENTS)}.`;
  if (decision.reason === 'REFERENCE_INVALID_CHARACTER') return "Not sent: the reference may only use letters A-Z and a-z, digits, spaces and / - ? : ( ) . , ' +";
  if (decision.reason === 'REFERENCE_TOO_LONG') return 'Not sent: the reference can be at most 140 characters.';
  return 'Not sent: enter an amount in euros, like 25.00.';
}
