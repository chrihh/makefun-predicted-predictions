// Bind the Harbor agent to predicted-predictions-week-01 by receipt.
// The nonce is sha256("makefun predicted bind v1\n<slug>\n<account>\n
// <agent>") in lowercase unpadded base32, carried as client_order_id
// on a resting BTC-USD limit buy at $1 that can never fill. The signed
// receipt plus handle land in ../PREDICTED.json for the repo root.
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID,
//      PREDICTED_AGENT_HANDLE.

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const SLUG = 'predicted-predictions-week-01';
const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');

function env(name) {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`missing ${name}`);
  return value;
}

function toBase32(bytes) {
  const chars = 'abcdefghijklmnopqrstuvwxyz234567';
  let text = '';
  let acc = 0;
  let width = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    width += 8;
    while (width >= 5) {
      width -= 5;
      text += chars[(acc >>> width) & 31];
    }
  }
  if (width > 0) text += chars[(acc << (5 - width)) & 31];
  return text;
}

const handle = env('PREDICTED_AGENT_HANDLE');
const preimage = ['makefun predicted bind v1', SLUG, env('MAKEFUN_ACCOUNT_ID'), env('PREDICTED_AGENT_ID')].join('\n');
const nonce = `mf1:${toBase32(createHash('sha256').update(preimage, 'utf8').digest()).slice(0, 40)}`;

const response = await fetch(`${API}/v1/orders`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${env('CT_API_KEY')}` },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  }),
});
const payload = await response.json();
if (!response.ok || !payload.receipt) {
  throw new Error(`bind failed HTTP ${response.status}: ${JSON.stringify(payload).slice(0, 300)}`);
}
writeFileSync(new URL('../PREDICTED.json', import.meta.url),
  `${JSON.stringify({ handle, order: payload.order, receipt: payload.receipt }, null, 2)}\n`);
console.log(`bound @${handle} to ${SLUG}`);
