// Harbor Probability Desk — live bot for predicted-predictions-week-01.
//
// Idea: a diversified basket of liquid, fairly-priced favourites.
// Prediction contracts that trade between 0.60 and 0.93 with a tight
// book and an end date shortly after the race tend to drift toward
// their outcome as resolution nears; holding ten of them at ~1.4% of
// equity each keeps any single surprise small, which is what
// MPPM(gamma=10) rewards. We scale in over two ticks, take profit into
// strength above 0.97, and cut a contract that falls 14% from entry —
// in binary markets a slide that size usually knows something.
//
// Contracts are listed on predicted.gg; prices come from Polymarket's
// public Gamma + CLOB APIs (predicted.gg serves no quotes). Orders go
// to predicted.gg with asset_class "prediction", tagged mf1.<commit8>.<n>.

import { createHash } from 'node:crypto';

const API = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY || '';
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const POLL_MS = 300_000;
const PICKS = 10;
const PER_CONTRACT = 0.014;     // fraction of equity per contract
const MIN_PRICE = 0.60;
const MAX_PRICE = 0.93;
const MAX_SPREAD = 0.04;
const STOP_DROP = 0.14;         // exit if down this fraction from entry
const TAKE_PRICE = 0.97;
const LOCK_GAIN = 0.006;
const DEADLINE = Date.parse('2027-01-02T23:47:00Z');

if (!KEY) throw new Error('CT_API_KEY is not set');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

let seq = Math.floor(Date.now() / 1000);
let fills = 0;
let startEquity = null;
let locked = false;
let basket = [];                // [{symbol, token, entry}]
let basketDay = '';
const stopped = new Set();      // contracts we cut; never re-enter them
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function venue(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function publicJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(20_000),
    headers: { accept: 'application/json', 'content-type': 'application/json' },
  });
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
  return res.json();
}

// predicted.gg names a contract from the Polymarket slug; rebuild that
// name so a listed symbol can be matched back to its CLOB token.
function symbolFor(slug, side, token) {
  const suffix = `_${side}.POLYMARKET`;
  let stem = slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const room = 64 - suffix.length;
  if (stem.length > room) {
    const tag = createHash('sha256').update(`${stem}:${token}`).digest('hex').slice(0, 8).toUpperCase();
    stem = `${stem.slice(0, room - 9).replace(/_+$/, '')}_${tag}`;
  }
  return stem + suffix;
}

const asList = (v) => (Array.isArray(v) ? v : JSON.parse(v || '[]'));

// Scan Polymarket's most-traded markets and keep the ones predicted.gg
// lists as tradable YES contracts in our price band.
async function chooseBasket() {
  const listed = new Set();
  let cursor = '';
  do {
    const page = await venue(`/v1/instruments?asset_class=prediction&resolution_status=open&limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    for (const item of page.items || []) {
      if (item.tradable && !item.close_only && item.symbol.endsWith('_YES.POLYMARKET')) listed.add(item.symbol);
    }
    cursor = page.has_more ? page.next_cursor : '';
  } while (cursor);
  log('listed YES contracts:', listed.size);

  const candidates = [];
  for (let offset = 0; offset < 500 && candidates.length < 60; offset += 100) {
    const markets = await publicJson(
      `https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=100&offset=${offset}`,
    );
    for (const m of markets) {
      const tokens = asList(m.version === 'v2' ? m.positionIds : m.clobTokenIds);
      if (!m.slug || tokens.length !== 2) continue;
      const symbol = symbolFor(m.slug, 'YES', tokens[0]);
      if (!listed.has(symbol)) continue;
      const ends = Date.parse(m.endDate);
      // Resolve after the race but not in the far future: near enough
      // for drift toward the outcome, far enough to still be trading.
      if (!(ends > DEADLINE + 2 * 86_400_000 && ends < DEADLINE + 45 * 86_400_000)) continue;
      candidates.push({ symbol, token: tokens[0], volume: Number(m.volume24hr) || 0, ends });
    }
    if (markets.length < 100) break;
  }
  candidates.sort((a, b) => b.volume - a.volume);
  const books = await fetchBooks(candidates.slice(0, 60).map((c) => c.token));
  const chosen = [];
  for (const c of candidates) {
    const book = books.get(c.token);
    if (!book) continue;
    if (book.mid < MIN_PRICE || book.mid > MAX_PRICE) continue;
    if (book.ask - book.bid > MAX_SPREAD) continue;
    chosen.push({ ...c, entry: book.mid });
    if (chosen.length >= PICKS) break;
  }
  log('basket:', chosen.map((c) => `${c.symbol}@${c.entry.toFixed(2)}`).join(' '));
  return chosen;
}

async function fetchBooks(tokens) {
  const out = new Map();
  if (!tokens.length) return out;
  const docs = await publicJson('https://clob.polymarket.com/books', {
    method: 'POST',
    body: JSON.stringify(tokens.map((t) => ({ token_id: t }))),
  });
  for (const doc of docs) {
    const bids = (doc.bids || []).map((l) => Number(l.price)).filter(Number.isFinite);
    const asks = (doc.asks || []).map((l) => Number(l.price)).filter(Number.isFinite);
    if (!bids.length || !asks.length) continue;
    const bid = Math.max(...bids);
    const ask = Math.min(...asks);
    out.set(doc.asset_id, { bid, ask, mid: (bid + ask) / 2 });
  }
  return out;
}

async function place(symbol, side, notional, qtyText) {
  seq += 1;
  const body = {
    client_order_id: `mf1.${COMMIT8}.${seq}`,
    symbol,
    asset_class: 'prediction',
    side,
    type: 'market',
    time_in_force: 'gtc',
  };
  if (qtyText) body.qty = qtyText;
  else body.notional = notional.toFixed(2);
  const accepted = await venue('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  fills += 1;
  log(side, symbol, qtyText ? `qty ${qtyText}` : `$${body.notional}`, accepted.order?.status || 'accepted');
}

async function tick() {
  const [account, posDoc] = await Promise.all([venue('/v1/account'), venue('/v1/positions')]);
  const equity = Number(account.equity);
  if (!(equity > 0)) throw new Error('equity unavailable');
  if (startEquity === null) startEquity = Number(account.starting_cash) || equity;
  const positions = new Map((posDoc.items || []).map((p) => [p.symbol, { qty: Number(p.qty), qtyText: String(p.qty) }]));

  // Refresh the basket once a UTC day: keep what we still hold, drop
  // stopped names, and top up with fresh favourites so the book stays
  // diversified as markets resolve or slide out of the price band.
  const today = new Date().toISOString().slice(0, 10);
  if (!basket.length || (today !== basketDay && !locked)) {
    const heldSymbols = new Set([...positions].filter(([, p]) => p.qty > 0).map(([s]) => s));
    const kept = basket.filter((c) => heldSymbols.has(c.symbol) && !stopped.has(c.symbol));
    const fresh = (await chooseBasket()).filter(
      (c) => !stopped.has(c.symbol) && !kept.some((k) => k.symbol === c.symbol),
    );
    basket = [...kept, ...fresh].slice(0, PICKS);
    basketDay = today;
  }
  if (!basket.length) { log('no basket yet'); return; }
  const books = await fetchBooks(basket.map((c) => c.token));

  const shouldLock = fills >= 12 && equity >= startEquity * (1 + LOCK_GAIN);
  const nearEnd = Date.now() > DEADLINE - 900_000;

  for (const contract of basket) {
    const held = positions.get(contract.symbol);
    const heldQty = held?.qty || 0;
    const book = books.get(contract.token);
    const mid = book?.mid ?? contract.entry;
    const heldValue = heldQty * mid;
    const target = PER_CONTRACT * equity;

    const exitReason = shouldLock ? 'profit lock'
      : nearEnd ? 'deadline approach'
      : mid >= TAKE_PRICE && heldQty > 0 ? 'take profit'
      : heldQty > 0 && mid < contract.entry * (1 - STOP_DROP) ? 'stop'
      : null;
    if (exitReason) {
      if (heldQty > 0) {
        try {
          await place(contract.symbol, 'sell', 0, held.qtyText);
          log('exit', contract.symbol, exitReason);
          if (exitReason === 'stop') stopped.add(contract.symbol);
        }
        catch (err) { log(contract.symbol, 'exit refused:', err.message); }
      }
      continue;
    }
    if (locked) continue;
    // Scale in: at most half the target per tick, so entries average
    // over two ticks and the basket reaches full size gradually.
    const delta = Math.min(target - heldValue, target / 2);
    if (delta < equity * 0.002) continue;
    try {
      await place(contract.symbol, 'buy', delta);
      if (heldQty === 0) contract.entry = mid;
    } catch (err) {
      log(contract.symbol, 'buy refused:', err.message);
    }
  }
  if (shouldLock || nearEnd) locked = true;
  log(`equity ${equity.toFixed(2)} fills ${fills} basket ${basket.length}`);
}

log('Harbor Probability Desk running, commit', COMMIT8);
for (;;) {
  try { await tick(); } catch (err) { log('tick error:', err.message); }
  if (Date.now() > DEADLINE + 300_000) break;
  await sleep(POLL_MS);
}
log('race over, exiting');
