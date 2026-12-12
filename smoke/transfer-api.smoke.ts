// Smoke tests: start the real server and check it answers. Few and fast on purpose.
// They prove the service starts and the pieces are wired together; the rules are proven by the unit tests.
// Run: npm run smoke  (Playwright starts the server; see playwright.config.ts)
import { expect, test } from '@playwright/test';

test('the service starts and reports healthy', async ({ request }) => {
  const response = await request.get('/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

// One ordinary transfer through the real server: sent, recorded, and read back. The limit rules
// (RISK-TL-BOUNDARY, RISK-TL-PARTIAL) are proven in tests/ and e2e/, not here.
test('one valid transfer is sent and counted against today', async ({ request }) => {
  // A new customer each run: locally Playwright may reuse a running server, which remembers today's transfers.
  const customer = `smoke-${Date.now().toString(36)}`;
  const sent = await request.post('/transfers', { data: { customer, amount: '25.00' } });
  expect(sent.status()).toBe(200);
  // REQ-TL-5: the default daily limit is €5,000.00, so €4,975.00 is left after €25.00.
  expect(await sent.json()).toMatchObject({ status: 'approved', leftToday: '€4,975.00' });
  const today = await request.get(`/transfers/today?customer=${customer}`);
  expect(await today.json()).toEqual({ leftToday: '€4,975.00' });
});

test('a broken request gets a clear 400, not a crash', async ({ request }) => {
  const response = await request.post('/transfers/decision', {
    // A Buffer is sent as is; a string would be JSON-encoded into a valid "{" string.
    data: Buffer.from('{'),
    headers: { 'content-type': 'application/json' },
  });
  expect(response.status()).toBe(400);
  expect(await response.json()).toEqual({ error: 'Body must be JSON' });
});
