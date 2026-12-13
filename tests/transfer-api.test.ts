// Unit tests for the HTTP API: routing, input checks and status codes.
// The limit rules themselves are proven in transfer-limit.test.ts; here we check the API passes them through.
import { describe, expect, it } from 'vitest';
import { createHandler, handleRequest } from '../src/transfer-api';
import { eur } from './money';

const post = (body: unknown) =>
  handleRequest({ method: 'POST', path: '/transfers/decision', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('GET /health', () => {
  it('answers ok', () => {
    expect(handleRequest({ method: 'GET', path: '/health', body: '' })).toEqual({ status: 200, body: { status: 'ok' } });
  });

  it('refuses other methods', () => {
    expect(handleRequest({ method: 'POST', path: '/health', body: '' })).toEqual({ status: 405, body: { error: 'Method not allowed' } });
  });
});

describe('POST /transfers/decision', () => {
  it('RISK-TL-BOUNDARY: approves a transfer that reaches the limit exactly', () => {
    expect(post({ amountCents: eur(5000), sentTodayCents: 0 })).toEqual({
      status: 200,
      body: { status: 'approved', remainingTodayCents: 0 },
    });
  });

  it('RISK-TL-PARTIAL: a rejection is a 200 answer with the reason and the unchanged amount left', () => {
    expect(post({ amountCents: eur(0.02), sentTodayCents: eur(4999.99) })).toEqual({
      status: 200,
      body: { status: 'rejected', reason: 'LIMIT_EXCEEDED', remainingTodayCents: eur(0.01) },
    });
  });

  it('uses the customer limit when one is sent', () => {
    expect(post({ amountCents: eur(100), sentTodayCents: 0, dailyLimitCents: eur(50) })).toEqual({
      status: 200,
      body: { status: 'rejected', reason: 'LIMIT_EXCEEDED', remainingTodayCents: eur(50) },
    });
  });

  it.each`
    case                          | body                                                          | error
    ${'body that is not JSON'}    | ${'{'}                                                        | ${'Body must be JSON'}
    ${'JSON null'}                | ${'null'}                                                     | ${'Body must be a JSON object'}
    ${'JSON number'}              | ${'5'}                                                        | ${'Body must be a JSON object'}
    ${'missing amount'}           | ${{ sentTodayCents: 0 }}                                      | ${'amountCents and sentTodayCents must be numbers'}
    ${'amount as text'}           | ${{ amountCents: '100', sentTodayCents: 0 }}                  | ${'amountCents and sentTodayCents must be numbers'}
    ${'missing day total'}        | ${{ amountCents: 100 }}                                       | ${'amountCents and sentTodayCents must be numbers'}
    ${'limit as text'}            | ${{ amountCents: 100, sentTodayCents: 0, dailyLimitCents: 'x' }} | ${'dailyLimitCents must be a number'}
    ${'negative day total'}       | ${{ amountCents: 100, sentTodayCents: -1 }}                   | ${'sentTodayCents must be a whole number of cents, zero or more'}
  `('rejects a $case with 400', ({ body, error }) => {
    expect(post(body)).toEqual({ status: 400, body: { error } });
  });

  it('refuses other methods', () => {
    expect(handleRequest({ method: 'GET', path: '/transfers/decision', body: '' }).status).toBe(405);
  });
});

it('answers 404 for an unknown path', () => {
  expect(handleRequest({ method: 'GET', path: '/nope', body: '' })).toEqual({ status: 404, body: { error: 'Not found' } });
});

describe('the transfer page API', () => {
  // A fresh handler has its own empty day ledger.
  const page = () => createHandler();
  const send = (handler: ReturnType<typeof createHandler>, body: unknown) =>
    handler({ method: 'POST', path: '/transfers', body: JSON.stringify(body) });

  it('POST /transfers sends a transfer and remembers it for the customer', () => {
    const handler = page();
    expect(send(handler, { customer: 'ana', amount: '4000' })).toMatchObject({ status: 200, body: { status: 'approved', leftToday: '€1,000.00' } });
    expect(handler({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'ana' } })).toEqual({
      status: 200,
      body: { leftToday: '€1,000.00' },
    });
  });

  it.each`
    case                     | body                                    | error
    ${'missing customer'}    | ${{ amount: '5' }}                      | ${'customer must be 1 to 40 lowercase letters, digits or dashes'}
    ${'customer with space'} | ${{ customer: 'a b', amount: '5' }}     | ${'customer must be 1 to 40 lowercase letters, digits or dashes'}
    ${'amount as a number'}  | ${{ customer: 'ana', amount: 5 }}       | ${'amount must be text, like "25.00"'}
    ${'JSON null'}           | ${null}                                 | ${'Body must be a JSON object'}
  `('POST /transfers rejects a $case with 400', ({ body, error }) => {
    expect(send(page(), body)).toEqual({ status: 400, body: { error } });
  });

  it('POST /transfers rejects a body that is not JSON', () => {
    expect(page()({ method: 'POST', path: '/transfers', body: '{' })).toEqual({ status: 400, body: { error: 'Body must be JSON' } });
  });

  // One reason to fail per row: a 41-character id in capitals would be rejected for the capitals alone.
  it.each`
    case                             | query
    ${'no customer'}                 | ${undefined}
    ${'an empty id'}                 | ${{ customer: '' }}
    ${'an id of 41 characters'}      | ${{ customer: 'a'.repeat(41) }}
    ${'an id with capital letters'}  | ${{ customer: 'Ana' }}
  `('GET /transfers/today rejects $case with 400', ({ query }) => {
    expect(page()({ method: 'GET', path: '/transfers/today', body: '', query })).toEqual({
      status: 400,
      body: { error: 'customer must be 1 to 40 lowercase letters, digits or dashes' },
    });
  });

  it('accepts a customer id of 1 character', () => {
    expect(page()({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'a' } })).toMatchObject({ status: 200 });
  });

  it('accepts a customer id of exactly 40 characters', () => {
    expect(page()({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'a'.repeat(40) } })).toMatchObject({ status: 200 });
  });

  it.each`
    method    | path
    ${'GET'}  | ${'/transfers'}
    ${'POST'} | ${'/transfers/today'}
  `('$method $path is not allowed', ({ method, path }) => {
    expect(page()({ method, path, body: '' })).toEqual({ status: 405, body: { error: 'Method not allowed' } });
  });
});

// REQ-TL-10: both endpoints take the customer id, so both get the same partitions from requirements/customer-id.md.
// One reason to fail per row. "none" leaves the customer out: the query for GET, the body field for POST.
describe('REQ-TL-10: the customer id, the same on POST /transfers and GET /transfers/today', () => {
  const CUSTOMER_ERROR = { error: 'customer must be 1 to 40 lowercase letters, digits or dashes' };
  const getToday = (customer: string | undefined) =>
    createHandler()({ method: 'GET', path: '/transfers/today', body: '', query: customer === undefined ? {} : { customer } });
  const postTransfer = (customer: string | undefined) =>
    createHandler()({ method: 'POST', path: '/transfers', body: JSON.stringify(customer === undefined ? { amount: '1.00' } : { customer, amount: '1.00' }) });
  const endpoints = [
    ['POST /transfers', postTransfer],
    ['GET /transfers/today', getToday],
  ] as const;

  describe.each(endpoints)('%s', (_endpoint, call) => {
    it.each`
      case                              | customer
      ${'no customer'}                  | ${undefined}
      ${'an empty id'}                  | ${''}
      ${'an id of 41 characters'}       | ${'a'.repeat(41)}
      ${'an id with a capital letter'}  | ${'Ana'}
      ${'an id with a space'}           | ${'a b'}
    `('rejects $case with 400', ({ customer }) => {
      expect(call(customer)).toEqual({ status: 400, body: CUSTOMER_ERROR });
    });

    it.each`
      case                              | customer
      ${'an id of 1 character'}         | ${'a'}
      ${'an id of exactly 40 characters'} | ${'a'.repeat(40)}
      ${'an id with a digit and a dash'} | ${'ana-2'}
    `('accepts $case', ({ customer }) => {
      expect(call(customer)).toMatchObject({ status: 200 });
    });
  });
});

// Expected answers come from the examples table in requirements/idempotent-transfers.md.
describe('RISK-TL-DUPLICATE · REQ-TL-9: POST /transfers with an Idempotency-Key', () => {
  const sendWithKey = (handler: ReturnType<typeof createHandler>, key: string | undefined, amount: string) =>
    handler({
      method: 'POST',
      path: '/transfers',
      body: JSON.stringify({ customer: 'ana', amount }),
      headers: key === undefined ? {} : { 'idempotency-key': key },
    });
  const left = (handler: ReturnType<typeof createHandler>) =>
    handler({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'ana' } }).body;

  it('a repeat with the same key and body gets the first answer, and the limit is used once', () => {
    const handler = createHandler();
    const first = sendWithKey(handler, 'k1', '4000.00');
    expect(first).toMatchObject({ status: 200, body: { status: 'approved', leftToday: '€1,000.00' } });
    expect(sendWithKey(handler, 'k1', '4000.00')).toEqual(first);
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it('the same key with a different body is rejected with 422 and nothing is sent', () => {
    const handler = createHandler();
    sendWithKey(handler, 'k1', '4000.00');
    expect(sendWithKey(handler, 'k1', '1.00')).toEqual({
      status: 422,
      body: { error: 'This Idempotency-Key was already used for a different transfer' },
    });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it('the same amount written as 4000 then 4000.00 is the same transfer: the first answer, and the limit is used once', () => {
    const handler = createHandler();
    const first = sendWithKey(handler, 'k1', '4000');
    expect(sendWithKey(handler, 'k1', '4000.00')).toEqual(first);
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it('4000 then 4000.01 under the same key is rejected with 422 and nothing is sent', () => {
    const handler = createHandler();
    sendWithKey(handler, 'k1', '4000');
    expect(sendWithKey(handler, 'k1', '4000.01')).toMatchObject({ status: 422 });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it('different keys are applied twice', () => {
    const handler = createHandler();
    sendWithKey(handler, 'k1', '4000.00');
    expect(sendWithKey(handler, 'k2', '1000.00')).toMatchObject({ status: 200, body: { status: 'approved', leftToday: '€0.00' } });
    expect(left(handler)).toEqual({ leftToday: '€0.00' });
  });

  it('without the header every request is decided, as before', () => {
    const handler = createHandler();
    sendWithKey(handler, undefined, '4000.00');
    expect(sendWithKey(handler, undefined, '4000.00')).toMatchObject({ status: 200, body: { status: 'rejected', reason: 'LIMIT_EXCEEDED' } });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it.each`
    case                          | key
    ${'a key of 1 character'}     | ${'k'}
    ${'a key of 100 characters'}  | ${'k'.repeat(100)}
  `('accepts $case', ({ key }) => {
    expect(sendWithKey(createHandler(), key, '1.00')).toMatchObject({ status: 200, body: { status: 'approved' } });
  });

  it('rejects a key given as a list of values with 400 and sends nothing', () => {
    const handler = createHandler();
    expect(
      handler({ method: 'POST', path: '/transfers', body: JSON.stringify({ customer: 'ana', amount: '1.00' }), headers: { 'idempotency-key': ['k'] } }),
    ).toEqual({ status: 400, body: { error: 'Idempotency-Key must be 1 to 100 characters' } });
    expect(left(handler)).toEqual({ leftToday: '€5,000.00' });
  });

  it.each`
    case                         | key
    ${'an empty key'}            | ${''}
    ${'a key of 101 characters'} | ${'k'.repeat(101)}
  `('rejects $case with 400 and sends nothing', ({ key }) => {
    const handler = createHandler();
    expect(sendWithKey(handler, key, '1.00')).toEqual({ status: 400, body: { error: 'Idempotency-Key must be 1 to 100 characters' } });
    expect(left(handler)).toEqual({ leftToday: '€5,000.00' });
  });

  it('a request that fails its input checks does not keep its key', () => {
    const handler = createHandler();
    expect(
      handler({ method: 'POST', path: '/transfers', body: '{', headers: { 'idempotency-key': 'k1' } }),
    ).toMatchObject({ status: 400 });
    expect(sendWithKey(handler, 'k1', '4000.00')).toMatchObject({ status: 200, body: { status: 'approved' } });
  });
  // Rows of the examples table added in PR #58, and the input checks that come before the key (REQ-TL-9).
  const sendBody = (handler: ReturnType<typeof createHandler>, key: string, body: unknown) =>
    handler({ method: 'POST', path: '/transfers', body: JSON.stringify(body), headers: { 'idempotency-key': key } });

  it('a repeat after a 422 still gets the first answer, and the limit is used once', () => {
    const handler = createHandler();
    const first = sendWithKey(handler, 'k1', '4000.00');
    expect(sendWithKey(handler, 'k1', '1.00')).toMatchObject({ status: 422 });
    expect(sendWithKey(handler, 'k1', '4000.00')).toEqual(first);
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it.each`
    case                         | body                                   | error
    ${'an invalid customer Ana'} | ${{ customer: 'Ana', amount: '4000.00' }} | ${'customer must be 1 to 40 lowercase letters, digits or dashes'}
    ${'an amount that is not text'} | ${{ customer: 'ana', amount: 4000 }}   | ${'amount must be text, like "25.00"'}
  `('a decided key sent with $case gets 400, nothing is sent, and the key keeps its first answer', ({ body, error }) => {
    const handler = createHandler();
    const first = sendWithKey(handler, 'k1', '4000.00');
    expect(sendBody(handler, 'k1', body)).toEqual({ status: 400, body: { error } });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
    expect(sendWithKey(handler, 'k1', '4000.00')).toEqual(first);
  });

  it('a key is not kept after a 400 for a bad customer: the same key with a valid body is decided fresh', () => {
    const handler = createHandler();
    expect(sendBody(handler, 'k1', { customer: 'Ana', amount: '4000.00' })).toMatchObject({ status: 400 });
    expect(sendWithKey(handler, 'k1', '4000.00')).toMatchObject({ status: 200, body: { status: 'approved', leftToday: '€1,000.00' } });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
  });

  it('a different body after a first answer that was a rejection gets 422, and nothing is sent', () => {
    const handler = createHandler();
    expect(sendWithKey(handler, 'k1', '5000.01')).toMatchObject({ status: 200, body: { status: 'rejected', reason: 'LIMIT_EXCEEDED' } });
    expect(sendWithKey(handler, 'k1', '1.00')).toMatchObject({ status: 422 });
    expect(left(handler)).toEqual({ leftToday: '€5,000.00' });
  });

  it('the same key with a different customer gets 422, and nothing is sent for either customer', () => {
    const handler = createHandler();
    sendWithKey(handler, 'k1', '4000.00');
    expect(sendBody(handler, 'k1', { customer: 'ben', amount: '4000.00' })).toMatchObject({ status: 422 });
    expect(left(handler)).toEqual({ leftToday: '€1,000.00' });
    expect(handler({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'ben' } }).body).toEqual({ leftToday: '€5,000.00' });
  });
});

// The payment reference on POST /transfers, from requirements/payment-reference.md (status: proposed).
// The reference rules themselves are proven in payment-reference.test.ts; here we check the API takes the
// field, refuses one that is not text, and returns it with the transfer.
describe('the payment reference on POST /transfers', () => {
  const sendWith = (body: unknown) => createHandler()({ method: 'POST', path: '/transfers', body: JSON.stringify(body) });

  describe('REQ-TL-15: an approved transfer returns its reference exactly as sent', () => {
    it('returns the reference of an approved transfer', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: 'INV-2026-0042' })).toMatchObject({
        status: 200,
        body: { status: 'approved', leftToday: '€4,900.00', reference: 'INV-2026-0042' },
      });
    });

    it('returns reference null when the transfer has none', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00' })).toMatchObject({ status: 200, body: { status: 'approved', reference: null } });
    });

    it('REQ-TL-11: returns reference null for an empty reference', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: '' })).toMatchObject({ status: 200, body: { status: 'approved', reference: null } });
    });
  });

  describe('RISK-TL-REFERENCE-LENGTH · REQ-TL-12: the reference is not trimmed', () => {
    it('returns the spaces before and after the reference', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: '  INV-1  ' })).toMatchObject({
        status: 200,
        body: { status: 'approved', reference: '  INV-1  ' },
      });
    });

    it('keeps a reference of only spaces, as sent', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: '   ' })).toMatchObject({ status: 200, body: { status: 'approved', reference: '   ' } });
    });

    it('passes REFERENCE_TOO_LONG through as a 200 rejection, nothing sent', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: 'A'.repeat(141) })).toMatchObject({
        status: 200,
        body: { status: 'rejected', reason: 'REFERENCE_TOO_LONG', leftToday: '€5,000.00' },
      });
    });
  });

  describe('RISK-TL-REFERENCE-CHARS · REQ-TL-13: a character outside the Latin set is rejected', () => {
    it('passes REFERENCE_INVALID_CHARACTER through as a 200 rejection, nothing sent', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: 'Faktura nr 5/Müller' })).toMatchObject({
        status: 200,
        body: { status: 'rejected', reason: 'REFERENCE_INVALID_CHARACTER', leftToday: '€5,000.00' },
      });
    });

    it('REQ-TL-14: a reference rejection uses none of the limit: what is left today is unchanged afterwards', () => {
      const handler = createHandler();
      const send = (reference: string) =>
        handler({ method: 'POST', path: '/transfers', body: JSON.stringify({ customer: 'ana', amount: '100.00', reference }) });
      send('INV_1');
      send('A'.repeat(141));

      expect(handler({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'ana' } }).body).toEqual({ leftToday: '€5,000.00' });
    });
  });

  describe('REQ-TL-11: a reference that is neither text nor null is refused before anything is decided', () => {
    it('REQ-TL-11: treats reference null as no reference, not as an error', () => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference: null })).toMatchObject({ status: 200, body: { status: 'approved', reference: null } });
    });

    it.each`
      case          | reference
      ${'a number'} | ${42}
      ${'an object'} | ${{ text: 'INV-1' }}
      ${'true'}     | ${true}
      ${'a list'}   | ${['INV-1']}
    `('rejects a reference that is $case with 400', ({ reference }) => {
      expect(sendWith({ customer: 'ana', amount: '100.00', reference })).toEqual({ status: 400, body: { error: 'reference must be text' } });
    });
  });

  describe('RISK-TL-DUPLICATE · REQ-TL-15, REQ-TL-9: the reference is part of the same body for an Idempotency-Key', () => {
    const post = (handler: ReturnType<typeof createHandler>, body: unknown) =>
      handler({ method: 'POST', path: '/transfers', body: JSON.stringify(body), headers: { 'idempotency-key': 'k1' } });

    it('rejects the same key with a different reference with 422, and sends nothing', () => {
      const handler = createHandler();
      post(handler, { customer: 'ana', amount: '100.00', reference: 'INV-1' });

      expect(post(handler, { customer: 'ana', amount: '100.00', reference: 'INV-2' })).toEqual({
        status: 422,
        body: { error: 'This Idempotency-Key was already used for a different transfer' },
      });
      expect(handler({ method: 'GET', path: '/transfers/today', body: '', query: { customer: 'ana' } }).body).toEqual({ leftToday: '€4,900.00' });
    });

    it('gives the first answer to a repeat with the same reference', () => {
      const handler = createHandler();
      const first = post(handler, { customer: 'ana', amount: '100.00', reference: 'INV-1' });

      expect(post(handler, { customer: 'ana', amount: '100.00', reference: 'INV-1' })).toEqual(first);
    });

    it('treats no reference, "" and null as the same reference: none', () => {
      const handler = createHandler();
      const first = post(handler, { customer: 'ana', amount: '100.00' });

      expect(post(handler, { customer: 'ana', amount: '100.00', reference: '' })).toEqual(first);
      expect(post(handler, { customer: 'ana', amount: '100.00', reference: null })).toEqual(first);
    });
  });
});
