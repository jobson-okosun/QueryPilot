import type { Database } from 'sql.js';

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: () => number, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)];

const pad2 = (n: number) => String(n).padStart(2, '0');

const isoDateOffset = (baseMs: number, daysAgo: number, extraMinutes: number) => {
  const d = new Date(baseMs - daysAgo * 86_400_000 + extraMinutes * 60_000);
  return (
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
  );
};

export const SCHEMA_DDL = `
PRAGMA foreign_keys = ON;

CREATE TABLE merchants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,
  country TEXT NOT NULL,
  city TEXT NOT NULL,
  kyc_status TEXT NOT NULL,
  fee_rate_bps INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  amount_usd REAL NOT NULL,
  currency TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  failure_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE payouts (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  amount_usd REAL NOT NULL,
  status TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  retry_count INTEGER NOT NULL,
  failure_code TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE subscriptions (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  plan TEXT NOT NULL,
  mrr_usd REAL NOT NULL,
  status TEXT NOT NULL,
  renews_at TEXT NOT NULL
);

CREATE TABLE webhook_events (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  event_type TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_transactions_merchant_created ON transactions(merchant_id, created_at);
CREATE INDEX idx_payouts_merchant_status ON payouts(merchant_id, status);
CREATE INDEX idx_users_merchant ON users(merchant_id);
`;

const MERCHANT_PREFIXES = [
  'PayNova',
  'KoraFlow',
  'ZestLedger',
  'NairaBridge',
  'SavvyPay',
  'AetherFin',
  'SwiftSettle',
  'LagosCart',
  'AbujaMart',
  'VeloxTrade',
  'CloudKiosk',
  'MintRail',
  'HarborPay',
  'PulseCommerce',
  'AnchorRemit',
  'OrbitHealth',
  'CrestLogistics',
  'DeltaMobility',
  'VerveGrid',
  'ApexRetail',
] as const;

const MERCHANT_SUFFIXES = ['Labs', 'Holdings', 'Pay', 'Digital', 'Systems', 'HQ', 'Global', 'Ventures'] as const;
const CITIES = [
  { country: 'NG', city: 'Abuja' },
  { country: 'NG', city: 'Lagos' },
  { country: 'GH', city: 'Accra' },
  { country: 'KE', city: 'Nairobi' },
  { country: 'UK', city: 'London' },
] as const;

const TIERS = ['enterprise', 'growth', 'starter'] as const;
const KYC_STATUSES = ['verified', 'verified', 'verified', 'pending_review', 'restricted'] as const;
const CHANNELS = ['card', 'bank_transfer', 'ussd', 'wallet'] as const;
const CURRENCIES = ['USD', 'NGN', 'GBP', 'KES'] as const;
const TX_FAILURES = ['insufficient_funds', 'issuer_timeout', '3ds_abandoned', 'velocity_limit', 'invalid_cvv'] as const;
const BANK_CODES = ['GTB-058', 'ZEN-057', 'ACC-044', 'UBA-033', 'KUDA-902', 'MON-505'] as const;
const PAYOUT_FAILURES = ['nip_switch_timeout', 'invalid_account', 'daily_limit_exceeded', 'bank_downtime'] as const;
const PLANS = [
  { plan: 'enterprise', mrr: 2400 },
  { plan: 'scale', mrr: 790 },
  { plan: 'growth', mrr: 290 },
  { plan: 'starter', mrr: 79 },
] as const;
const WEBHOOK_TYPES = [
  'charge.success',
  'charge.failed',
  'payout.settled',
  'payout.failed',
  'subscription.renewed',
  'dispute.opened',
] as const;

export function seedDatabase(db: Database): void {
  const rng = mulberry32(20261214);
  const baseMs = Date.UTC(2026, 11, 14, 12, 0, 0);

  db.run('BEGIN TRANSACTION;');
  db.run(SCHEMA_DDL);

  // 1. 40 Merchants
  const insertMerchant = db.prepare(
    'INSERT INTO merchants (id, name, tier, country, city, kyc_status, fee_rate_bps, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
  );
  for (let i = 1; i <= 40; i++) {
    const loc = pick(rng, CITIES);
    const tier = i <= 8 ? 'enterprise' : i <= 22 ? 'growth' : pick(rng, TIERS);
    const kyc = i % 13 === 0 ? 'pending_review' : i % 19 === 0 ? 'restricted' : pick(rng, KYC_STATUSES);
    const name = `${MERCHANT_PREFIXES[(i - 1) % MERCHANT_PREFIXES.length]} ${MERCHANT_SUFFIXES[Math.floor((i - 1) / 5) % MERCHANT_SUFFIXES.length]}`;
    const feeBps = tier === 'enterprise' ? 95 : tier === 'growth' ? 140 : 185;
    insertMerchant.run([i, name, tier, loc.country, loc.city, kyc, feeBps, isoDateOffset(baseMs, 120 + i * 4, i * 17)]);
  }
  insertMerchant.free();

  // 2. 120 Users
  const insertUser = db.prepare(
    'INSERT INTO users (id, merchant_id, email, role, last_active_at) VALUES (?, ?, ?, ?, ?);'
  );
  const roles = ['owner', 'developer', 'finance_ops', 'analyst'] as const;
  for (let i = 1; i <= 120; i++) {
    const merchantId = ((i - 1) % 40) + 1;
    const role = roles[(i - 1) % roles.length];
    const email = `ops${i}@merchant${merchantId}.dev`;
    insertUser.run([i, merchantId, email, role, isoDateOffset(baseMs, Math.floor(rng() * 30), i * 11)]);
  }
  insertUser.free();

  // 3. 1,200 Transactions
  const insertTx = db.prepare(
    'INSERT INTO transactions (id, merchant_id, amount_usd, currency, channel, status, latency_ms, failure_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);'
  );
  for (let i = 1; i <= 1200; i++) {
    const merchantId = ((i * 7) % 40) + 1;
    const channel = pick(rng, CHANNELS);
    const currency = pick(rng, CURRENCIES);
    const daysAgo = Math.floor(rng() * 45);
    // Make ussd & some merchants slightly more prone to latency/failure for realistic insights
    const failChance = channel === 'ussd' ? 0.24 : merchantId % 5 === 0 ? 0.19 : 0.08;
    const isFailed = rng() < failChance;
    const status = isFailed ? 'failed' : rng() < 0.04 ? 'pending' : 'success';
    const amount = Number((18 + rng() * (merchantId <= 8 ? 3400 : 850)).toFixed(2));
    const latency = Math.round((channel === 'ussd' ? 420 : 110) + rng() * (isFailed ? 1400 : 380));
    const failureReason = isFailed ? pick(rng, TX_FAILURES) : null;
    insertTx.run([i, merchantId, amount, currency, channel, status, latency, failureReason, isoDateOffset(baseMs, daysAgo, i % 600)]);
  }
  insertTx.free();

  // 4. 450 Payouts
  const insertPayout = db.prepare(
    'INSERT INTO payouts (id, merchant_id, amount_usd, status, bank_code, retry_count, failure_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
  );
  for (let i = 1; i <= 450; i++) {
    const merchantId = ((i * 3) % 40) + 1;
    const daysAgo = Math.floor(rng() * 35);
    const failBias = merchantId % 4 === 0 ? 0.34 : 0.14;
    const status = rng() < failBias ? 'failed' : rng() < 0.09 ? 'processing' : 'settled';
    const amount = Number((120 + rng() * 9800).toFixed(2));
    const bankCode = pick(rng, BANK_CODES);
    const retries = status === 'failed' ? 1 + Math.floor(rng() * 4) : rng() < 0.2 ? 1 : 0;
    const failureCode = status === 'failed' ? pick(rng, PAYOUT_FAILURES) : null;
    insertPayout.run([i, merchantId, amount, status, bankCode, retries, failureCode, isoDateOffset(baseMs, daysAgo, i % 400)]);
  }
  insertPayout.free();

  // 5. 80 Subscriptions
  const insertSub = db.prepare(
    'INSERT INTO subscriptions (id, merchant_id, plan, mrr_usd, status, renews_at) VALUES (?, ?, ?, ?, ?, ?);'
  );
  for (let i = 1; i <= 80; i++) {
    const merchantId = ((i - 1) % 40) + 1;
    const chosen = PLANS[(i + merchantId) % PLANS.length];
    const status = i % 11 === 0 ? 'past_due' : i % 15 === 0 ? 'canceled' : 'active';
    insertSub.run([i, merchantId, chosen.plan, chosen.mrr, status, isoDateOffset(baseMs, -Math.floor(rng() * 28), i * 19)]);
  }
  insertSub.free();

  // 6. 300 Webhook Events
  const insertWebhook = db.prepare(
    'INSERT INTO webhook_events (id, merchant_id, event_type, http_status, attempts, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?);'
  );
  for (let i = 1; i <= 300; i++) {
    const merchantId = ((i * 5) % 40) + 1;
    const eventType = pick(rng, WEBHOOK_TYPES);
    const failed = rng() < 0.16;
    const httpStatus = failed ? (rng() < 0.5 ? 502 : 504) : 200;
    const attempts = failed ? 2 + Math.floor(rng() * 4) : 1;
    const latency = Math.round(failed ? 1800 + rng() * 3200 : 85 + rng() * 340);
    insertWebhook.run([i, merchantId, eventType, httpStatus, attempts, latency, isoDateOffset(baseMs, Math.floor(rng() * 21), i * 7)]);
  }
  insertWebhook.free();

  db.run('COMMIT;');
}

