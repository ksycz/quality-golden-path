// Payment data scan: fails on real-looking card numbers or IBANs in any tracked file.
// Run: npm run check:data
//
// Test data in this repo must be synthetic (amounts and limits only), and agents sometimes
// paste realistic-looking data into fixtures. This catches it before it is committed to main.

import { readFileSync } from 'node:fs';
import { fail, pass, trackedTextFiles } from './lib.mjs';
import { findPaymentData } from './payment-data.mjs';

const hits = [];
// package-lock.json is skipped: it is full of long hashes and integrity strings.
for (const file of trackedTextFiles().filter((f) => f !== 'package-lock.json')) {
  for (const { line, kind } of findPaymentData(readFileSync(file, 'utf8'))) hits.push(`${file}:${line} ${kind}`);
}
if (hits.length > 0) fail(`Real-looking payment data found:\n  ${hits.join('\n  ')}`);
pass('No real-looking payment data in tracked files');
