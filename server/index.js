import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Client } from '@gradio/client';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import twilio from 'twilio';
import Razorpay from 'razorpay';

// Local secrets (HF_TOKEN for the full-outfit model below) — server/.env,
// gitignored, never committed. Missing file is fine, just means that one
// feature stays unavailable.
try {
  process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '.env'));
} catch {
  // no .env present — fine, HF_TOKEN-dependent features just won't be available
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PORT = process.env.PORT || 5500;
const SPACE = 'yisol/IDM-VTON';
// CatVTON is the only free model found that supports a true single-pass
// "overall" (full outfit) mode — needed for one-piece garments like a lehenga
// or saree, which IDM-VTON above can only (mis)handle as an upper-body top.
// Requires a Hugging Face token (HF_TOKEN in server/.env) — anonymous requests
// get 0s of its shared ZeroGPU quota.
const FULL_OUTFIT_SPACE = 'zhengchong/CatVTON';

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

const { Pool } = pg;
const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Internal Railway connections (*.railway.internal) don't need SSL;
  // external/public connections (*.proxy.rlwy.net or Render etc.) do. A local
  // dev Postgres (localhost/127.0.0.1) also doesn't support SSL out of the box.
  ssl: /\.railway\.internal|localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '') ? false
    : process.env.DATABASE_URL ? { rejectUnauthorized: false }
    : false,
});

// --- Trial Room credits: users identified by phone (OTP login), plus a
// purchase audit trail. credits_remaining lives directly on the user row
// (not derived from a ledger) so the atomic decrement in requireCredit below
// can be a single conditional UPDATE.
// Sequential (not fired in parallel like the query above) because
// credit_transactions references users(id) — running both concurrently on
// the pool race, and the FK creation can hit "relation users does not exist"
// if it lands first.
(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        phone TEXT UNIQUE NOT NULL,
        credits_remaining INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS credit_transactions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        razorpay_order_id TEXT NOT NULL,
        razorpay_payment_id TEXT,
        plan TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        credits_granted INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'created',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_credit_tx_user ON credit_transactions(user_id)`);
  } catch (err) {
    console.error('[db] credits table init failed:', err);
  }
})();

// --- Auth: phone + OTP login (Twilio Verify), JWT sessions ---
// Twilio Verify owns OTP generation/expiry/resend-throttling — no OTP code or
// expiry timestamp is stored on our side, which is the whole point of using it.

// Authenticates with an API Key (SK...) + Secret rather than the account's
// main Auth Token — Twilio's recommended safer credential, since it can be
// revoked independently without rotating the primary Auth Token. The account
// SID is still required so Twilio knows which account the key belongs to.
const twilioClient = process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_API_KEY_SID && process.env.TWILIO_API_KEY_SECRET
  ? twilio(process.env.TWILIO_API_KEY_SID, process.env.TWILIO_API_KEY_SECRET, { accountSid: process.env.TWILIO_ACCOUNT_SID })
  : null;

// Dev-only bypass — Twilio Verify needs a payment method on the account
// before it'll send real SMS, which blocks local development until that's
// set up. With OTP_DEV_BYPASS=true, /otp/send is a no-op (no real SMS) and
// /otp/verify accepts a fixed code for any phone number, so the rest of the
// login/credits/payment flow can be built and tested without Twilio at all.
// Never set this in a deployed environment — logged loudly on boot so it's
// hard to leave on by accident.
const otpDevBypass = process.env.OTP_DEV_BYPASS === 'true';
const DEV_BYPASS_CODE = '000000';
if (otpDevBypass) {
  console.warn('[auth] OTP_DEV_BYPASS is ON — no real SMS is sent, any phone number accepts code 000000. Do not use in production.');
}

const PHONE_RE = /^\+[1-9]\d{7,14}$/;

app.post('/api/auth/otp/send', async (req, res) => {
  const { phone } = req.body || {};
  if (typeof phone !== 'string' || !PHONE_RE.test(phone)) {
    return res.status(400).json({ error: 'A valid phone number in +countrycode format is required.' });
  }
  if (otpDevBypass) return res.json({ ok: true });
  if (!twilioClient || !process.env.TWILIO_VERIFY_SERVICE_SID) {
    return res.status(503).json({ error: 'OTP login is not configured on the server yet.' });
  }
  try {
    await twilioClient.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verifications.create({ to: phone, channel: 'sms' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth/otp/send] failed:', err);
    res.status(502).json({ error: 'Could not send the verification code. Please try again.' });
  }
});

app.post('/api/auth/otp/verify', async (req, res) => {
  const { phone, code } = req.body || {};
  if (typeof phone !== 'string' || !PHONE_RE.test(phone) || typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ error: 'Phone and code are required.' });
  }
  if (!otpDevBypass && (!twilioClient || !process.env.TWILIO_VERIFY_SERVICE_SID)) {
    return res.status(503).json({ error: 'OTP login is not configured on the server yet.' });
  }
  try {
    const approved = otpDevBypass
      ? code === DEV_BYPASS_CODE
      : (
          await twilioClient.verify.v2
            .services(process.env.TWILIO_VERIFY_SERVICE_SID)
            .verificationChecks.create({ to: phone, code })
        ).status === 'approved';
    if (!approved) {
      return res.status(401).json({ error: 'Invalid or expired code.' });
    }

    const { rows } = await db.query(
      `INSERT INTO users (phone) VALUES ($1)
       ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
       RETURNING id, phone, credits_remaining`,
      [phone]
    );
    const user = rows[0];
    const token = jwt.sign({ userId: user.id, phone: user.phone }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, phone: user.phone, creditsRemaining: user.credits_remaining });
  } catch (err) {
    console.error('[auth/otp/verify] failed:', err);
    res.status(502).json({ error: 'Could not verify the code. Please try again.' });
  }
});

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
  }
}

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT phone, credits_remaining FROM users WHERE id = $1', [req.userId]);
    if (rows.length === 0) return res.status(401).json({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
    res.json({ phone: rows[0].phone, creditsRemaining: rows[0].credits_remaining });
  } catch (err) {
    console.error('[auth/me] failed:', err);
    res.status(500).json({ error: 'Could not load account.' });
  }
});

// --- Credits: atomic decrement guard for the paid try-on endpoint below, plus
// Razorpay purchase flow (₹50 -> 4 credits, ₹100 -> 10 credits). ---

const CREDIT_PLANS = {
  plan_50: { amountPaise: 5000, credits: 4 },
  plan_100: { amountPaise: 10000, credits: 10 },
};

const razorpay = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
  ? new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET })
  : null;

// Dev-only bypass — lets testing exercise the real Fashn.ai try-on without
// needing a Razorpay purchase for every attempt. Never set this in a
// deployed environment — logged loudly on boot so it's hard to leave on by
// accident, same pattern as OTP_DEV_BYPASS above.
const creditCheckDevBypass = process.env.CREDIT_CHECK_DEV_BYPASS === 'true';
if (creditCheckDevBypass) {
  console.warn('[credits] CREDIT_CHECK_DEV_BYPASS is ON — /api/tryon-fashn will not require or spend credits. Do not use in production.');
}

// A single conditional UPDATE is atomic at the row level in Postgres — two
// concurrent requests from the same user can't both succeed off the same
// last credit, since the second UPDATE re-evaluates credits_remaining > 0
// against the value the first one already wrote.
async function requireCredit(req, res, next) {
  if (creditCheckDevBypass) return next();
  try {
    const { rows } = await db.query(
      `UPDATE users SET credits_remaining = credits_remaining - 1
       WHERE id = $1 AND credits_remaining > 0
       RETURNING credits_remaining`,
      [req.userId]
    );
    if (rows.length === 0) {
      return res.status(402).json({ error: 'No credits remaining.', code: 'INSUFFICIENT_CREDITS' });
    }
    req.creditsRemainingAfter = rows[0].credits_remaining;
    next();
  } catch (err) {
    console.error('[requireCredit] failed:', err);
    res.status(500).json({ error: 'Could not check credit balance.' });
  }
}

app.post('/api/credits/purchase/order', requireAuth, async (req, res) => {
  const { plan } = req.body || {};
  const planConfig = CREDIT_PLANS[plan];
  if (!planConfig) return res.status(400).json({ error: 'Unknown plan.' });
  if (!razorpay) return res.status(503).json({ error: 'Payments are not configured on the server yet.' });

  try {
    const order = await razorpay.orders.create({
      amount: planConfig.amountPaise,
      currency: 'INR',
      receipt: `credits-${req.userId}-${Date.now()}`,
    });
    await db.query(
      `INSERT INTO credit_transactions (user_id, razorpay_order_id, plan, amount_paise, credits_granted, status)
       VALUES ($1, $2, $3, $4, $5, 'created')`,
      [req.userId, order.id, plan, planConfig.amountPaise, planConfig.credits]
    );
    res.json({ orderId: order.id, amount: planConfig.amountPaise, currency: 'INR', keyId: process.env.RAZORPAY_KEY_ID });
  } catch (err) {
    console.error('[credits/purchase/order] failed:', err);
    res.status(502).json({ error: 'Could not start the payment. Please try again.' });
  }
});

app.post('/api/credits/purchase/verify', requireAuth, async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing payment verification fields.' });
  }
  if (!process.env.RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ error: 'Payments are not configured on the server yet.' });
  }

  // Never trust a client-reported "payment succeeded" — verify the HMAC
  // signature Razorpay computed over the order+payment ids using our secret.
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected);
  const givenBuf = Buffer.from(String(razorpay_signature));
  const valid = expectedBuf.length === givenBuf.length && crypto.timingSafeEqual(expectedBuf, givenBuf);

  if (!valid) {
    await db.query(
      `UPDATE credit_transactions SET status = 'failed' WHERE razorpay_order_id = $1 AND user_id = $2 AND status = 'created'`,
      [razorpay_order_id, req.userId]
    );
    return res.status(400).json({ error: 'Payment verification failed.' });
  }

  try {
    // Guarded by status='created' so a duplicate verify call (e.g. the
    // Checkout.js callback firing twice) can't credit the account twice.
    const { rows } = await db.query(
      `UPDATE credit_transactions
       SET status = 'paid', razorpay_payment_id = $1
       WHERE razorpay_order_id = $2 AND user_id = $3 AND status = 'created'
       RETURNING credits_granted`,
      [razorpay_payment_id, razorpay_order_id, req.userId]
    );

    if (rows.length > 0) {
      await db.query('UPDATE users SET credits_remaining = credits_remaining + $1 WHERE id = $2', [
        rows[0].credits_granted,
        req.userId,
      ]);
    }
    // rows.length === 0 means this order was already verified before — fall
    // through and just report the current balance instead of double-crediting.

    const { rows: userRows } = await db.query('SELECT credits_remaining FROM users WHERE id = $1', [req.userId]);
    res.json({ ok: true, creditsRemaining: userRows[0].credits_remaining });
  } catch (err) {
    console.error('[credits/purchase/verify] failed:', err);
    res.status(500).json({ error: 'Could not confirm the payment. Contact support if you were charged.' });
  }
});

// --- Real AI virtual try-on proxy (free IDM-VTON Hugging Face Space) ---

let clientPromise = null;
function getClient() {
  if (!clientPromise) {
    clientPromise = Client.connect(SPACE).catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

// After any AI model generates a result, the URL it returns points to the
// model provider's own servers (HuggingFace CDN, Fashn CDN, etc.). Returning
// that URL directly to the browser means:
//   1. The browser fetches across the internet to a foreign CDN — slow,
//      especially from India.
//   2. Those URLs can expire within minutes (HF temp files especially).
//   3. Any HF reliability issues become visible to the customer.
// Downloading it here and serving from our own Railway/local backend means
// the browser loads from our server (same region, stable URL, no expiry).
async function downloadResultLocally(externalUrl) {
  const response = await fetch(externalUrl);
  if (!response.ok) throw new Error(`Could not download result image: ${response.status}`);
  const buf = Buffer.from(await response.arrayBuffer());
  const contentType = (response.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
  const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
  const ext = extMap[contentType] || '.jpg';
  const filename = `result-${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  return `/uploads/${filename}`;
}

async function toBlob(source) {
  if (typeof source !== 'string') {
    throw new Error('Image must be a data URL or http(s) URL string');
  }
  if (source.startsWith('data:')) {
    const [, meta, base64] = source.match(/^data:(.*?);base64,(.*)$/s) || [];
    if (!base64) throw new Error('Malformed data URL');
    return new Blob([Buffer.from(base64, 'base64')], { type: meta || 'image/png' });
  }
  if (source.startsWith('http://') || source.startsWith('https://')) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`Failed to fetch garment image: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    return new Blob([buf], { type: res.headers.get('content-type') || 'image/png' });
  }
  // relative path like /uploads/xyz.jpg served by this same server
  if (source.startsWith('/')) {
    return toBlob(`http://localhost:${PORT}${source}`);
  }
  throw new Error('Unsupported image source');
}

app.post('/api/tryon', async (req, res) => {
  const { personImage, garmentImage, garmentDescription } = req.body || {};
  if (!personImage || !garmentImage) {
    return res.status(400).json({ error: 'personImage and garmentImage are required' });
  }

  try {
    const [personBlob, garmentBlob] = await Promise.all([toBlob(personImage), toBlob(garmentImage)]);
    const client = await getClient();

    const result = await client.predict('/tryon', {
      dict: { background: personBlob, layers: [], composite: null },
      garm_img: garmentBlob,
      garment_des: garmentDescription || 'garment',
      is_checked: true,
      is_checked_crop: false,
      denoise_steps: 20,
      seed: Math.floor(Math.random() * 100000),
    });

    const [output, mask] = result.data || [];
    if (!output?.url) throw new Error('Model returned no output image');

    const localPath = await downloadResultLocally(output.url);
    res.json({ resultUrl: localPath, maskUrl: null });
  } catch (err) {
    console.error('[tryon] failed:', err);
    res.status(502).json({ error: err.message || 'Try-on generation failed. The free model queue may be busy — try again shortly.' });
  }
});

// --- Full-outfit AI try-on (free CatVTON Hugging Face Space, ZeroGPU) ---
// One-piece garments (lehenga, saree, gown) aren't an "upper body garment" —
// applying them through IDM-VTON above produces the broken split-top result
// users were seeing. CatVTON's cloth_type="overall" mode is built for exactly
// this case, but its ZeroGPU quota is 0s for anonymous requests — needs HF_TOKEN.

// A blank (uniform-colour) 768x1024 grayscale PNG, matching the model's
// expected working resolution — see the comment at its usage below for why
// this (rather than an empty layers array) is required. A 1x1 placeholder
// here caused "broken data stream when reading image file" from their
// backend, so this is sized to match their pipeline's args.width/height.
const BLANK_MASK_BLOB = new Blob(
  [
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAwAAAAQACAAAAABzTWHcAAADEklEQVR4nO3BgQAAAADDoPlTX+EAVQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB8BgS0AAHvCFTWAAAAAElFTkSuQmCC',
      'base64'
    ),
  ],
  { type: 'image/png' }
);

let fullOutfitClientPromise = null;
function getFullOutfitClient() {
  if (!fullOutfitClientPromise) {
    fullOutfitClientPromise = Client.connect(FULL_OUTFIT_SPACE, { token: process.env.HF_TOKEN }).catch((err) => {
      fullOutfitClientPromise = null;
      throw err;
    });
  }
  return fullOutfitClientPromise;
}

app.post('/api/tryon-overall', async (req, res) => {
  const { personImage, garmentImage } = req.body || {};
  if (!personImage || !garmentImage) {
    return res.status(400).json({ error: 'personImage and garmentImage are required' });
  }
  if (!process.env.HF_TOKEN) {
    return res.status(503).json({
      error: 'Full-outfit AI try-on needs a Hugging Face token configured on the server (add HF_TOKEN to server/.env and restart).',
    });
  }

  try {
    const [personBlob, garmentBlob] = await Promise.all([toBlob(personImage), toBlob(garmentImage)]);
    const client = await getFullOutfitClient();

    // CatVTON's app.py does `person_image["layers"][0]` unconditionally — an
    // empty layers array throws IndexError before it ever gets to check
    // whether a mask was actually drawn. A single blank (uniform-colour) layer
    // satisfies that indexing and is recognized by their own code as "no mask
    // drawn" (np.unique length 1), which makes it fall back to their
    // automasker — exactly the "just auto-detect the body region" behavior we
    // want since we're not offering manual mask-painting in our UI.
    const result = await client.predict('/submit_function', {
      person_image: { background: personBlob, layers: [BLANK_MASK_BLOB], composite: null },
      cloth_image: garmentBlob,
      cloth_type: 'overall',
      // Their own UI default is 50 — we'd dropped this to 30 to mirror the
      // IDM-VTON endpoint's speed tradeoff, but that traded away noticeable
      // sharpness (reported as "its blurred"). Full default costs more time
      // and HF GPU-quota per generation, but the result is visibly crisper.
      num_inference_steps: 50,
      guidance_scale: 2.5,
      seed: Math.floor(Math.random() * 10000),
      show_type: 'result only',
    });

    const output = result.data?.[0];
    const externalUrl = output?.url || output?.path;
    if (!externalUrl) throw new Error('Model returned no output image');

    const localPath = await downloadResultLocally(externalUrl);
    res.json({ resultUrl: localPath });
  } catch (err) {
    console.error('[tryon-overall] failed:', err);
    const message = err?.message?.includes('quota')
      ? 'Hugging Face GPU quota exceeded for today — full-outfit try-on will work again once it resets.'
      : err.message || 'Full-outfit try-on failed. The free model queue may be busy — try again shortly.';
    res.status(502).json({ error: message });
  }
});

// --- Paid try-on quality eval: Fashn.ai (https://docs.fashn.ai) ---
// Async job API: POST /v1/run returns a prediction id, poll GET
// /v1/status/:id until status is "completed" (or "failed"). Needs
// FASHN_API_KEY in server/.env. This is a separate endpoint from the free
// /api/tryon and /api/tryon-overall above — kept side-by-side deliberately so
// we can A/B compare quality before deciding whether to switch over for real.
const FASHN_API_BASE = 'https://api.fashn.ai/v1';
const FASHN_POLL_INTERVAL_MS = 1500;
const FASHN_POLL_TIMEOUT_MS = 60 * 1000;

app.post('/api/tryon-fashn', requireAuth, requireCredit, async (req, res) => {
  const { personImage, garmentImage, category } = req.body || {};
  if (!personImage || !garmentImage) {
    // Bad request before any Fashn.ai call was attempted — refund the credit
    // requireCredit already debited, since nothing was actually generated.
    // (Skipped under the dev bypass, since nothing was debited to begin with.)
    if (!creditCheckDevBypass) await db.query('UPDATE users SET credits_remaining = credits_remaining + 1 WHERE id = $1', [req.userId]);
    return res.status(400).json({ error: 'personImage and garmentImage are required' });
  }
  if (!process.env.FASHN_API_KEY) {
    if (!creditCheckDevBypass) await db.query('UPDATE users SET credits_remaining = credits_remaining + 1 WHERE id = $1', [req.userId]);
    return res.status(503).json({
      error: 'Fashn.ai try-on needs an API key configured on the server (add FASHN_API_KEY to server/.env and restart).',
    });
  }

  try {
    const runRes = await fetch(`${FASHN_API_BASE}/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.FASHN_API_KEY}`,
      },
      // The published docs show model_image/garment_image as top-level fields,
      // but the live API actually rejects that with "Missing inputs field" —
      // confirmed by testing against the real endpoint that everything besides
      // model_name needs to be nested under "inputs".
      body: JSON.stringify({
        model_name: 'tryon-v1.6',
        inputs: {
          model_image: personImage,
          garment_image: garmentImage,
          category: category || 'auto',
          mode: 'balanced',
        },
      }),
    });
    const runJson = await runRes.json();
    // Fashn.ai's error field isn't always a plain string (e.g. validation
    // errors come back as an object/array) — stringify anything that isn't
    // already a string so it doesn't collapse into the useless "[object
    // Object]" that new Error(nonString) produces.
    if (!runRes.ok || runJson.error) {
      const message = typeof runJson.error === 'string' ? runJson.error
        : runJson.error ? JSON.stringify(runJson.error)
        : `Fashn.ai returned HTTP ${runRes.status}`;
      throw new Error(message);
    }

    const predictionId = runJson.id;
    const deadline = Date.now() + FASHN_POLL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, FASHN_POLL_INTERVAL_MS));
      const statusRes = await fetch(`${FASHN_API_BASE}/status/${predictionId}`, {
        headers: { Authorization: `Bearer ${process.env.FASHN_API_KEY}` },
      });
      const statusJson = await statusRes.json();
      if (statusJson.status === 'completed') {
        const localPath = await downloadResultLocally(statusJson.output?.[0]);
        return res.json({ resultUrl: localPath, creditsRemaining: req.creditsRemainingAfter });
      }
      if (statusJson.status === 'failed') {
        const message = typeof statusJson.error === 'string' ? statusJson.error
          : statusJson.error ? JSON.stringify(statusJson.error)
          : 'Fashn.ai generation failed';
        throw new Error(message);
      }
      // else: starting / in_queue / processing — keep polling
    }
    throw new Error('Fashn.ai timed out waiting for the result.');
  } catch (err) {
    console.error('[tryon-fashn] failed:', err);
    // The generation didn't produce a result — refund the credit requireCredit
    // debited up front, since the customer shouldn't pay for a failed attempt.
    // (Skipped under the dev bypass, since nothing was debited to begin with.)
    if (!creditCheckDevBypass) {
      try {
        await db.query('UPDATE users SET credits_remaining = credits_remaining + 1 WHERE id = $1', [req.userId]);
      } catch (refundErr) {
        console.error('[tryon-fashn] credit refund failed:', refundErr);
      }
    }
    res.status(502).json({ error: err.message || 'Fashn.ai try-on failed.' });
  }
});

// --- Showroom TV display: the tablet pairs with a big-screen TV via a short
// room code and pushes each try-on result to it over Server-Sent Events. The
// TV never needs the image bytes pushed to it directly — results already
// live at a stable /uploads/... path on this same server (downloadResultLocally
// above), so the TV just needs to be told which path to load. State is
// in-memory only (no DB): a server restart just means TVs reconnect (native
// EventSource reconnect) and replay whatever's currently in the map.
const DISPLAY_CODE_RE = /^[A-Za-z0-9]{3,12}$/;
const RESULT_PATH_RE = /^\/uploads\/[\w.-]+$/;
const displayRooms = new Map(); // code -> { clients: Set<Response>, lastResult: { resultPath: string } | null }

function getDisplayRoom(code) {
  let room = displayRooms.get(code);
  if (!room) {
    room = { clients: new Set(), lastResult: null };
    displayRooms.set(code, room);
  }
  return room;
}

function sseWrite(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

app.get('/api/display/:code/stream', (req, res) => {
  const { code } = req.params;
  if (!DISPLAY_CODE_RE.test(code)) return res.status(400).end();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders?.();

  const room = getDisplayRoom(code);
  room.clients.add(res);
  if (room.lastResult) sseWrite(res, 'result', room.lastResult);

  // Keeps the connection alive through proxies (e.g. Railway) that drop idle
  // HTTP connections — a comment line is invisible to EventSource's onmessage.
  const pingInterval = setInterval(() => res.write(':ping\n\n'), 20000);

  req.on('close', () => {
    clearInterval(pingInterval);
    room.clients.delete(res);
  });
});

app.post('/api/display/:code/push', (req, res) => {
  const { code } = req.params;
  const { resultPath } = req.body || {};
  if (!DISPLAY_CODE_RE.test(code)) return res.status(400).json({ error: 'Invalid display code.' });
  // Only ever accept our own generated result files — otherwise anyone who
  // guesses a short room code could push arbitrary image URLs to a showroom TV.
  if (typeof resultPath !== 'string' || !RESULT_PATH_RE.test(resultPath)) {
    return res.status(400).json({ error: 'Invalid resultPath.' });
  }

  const room = getDisplayRoom(code);
  room.lastResult = { resultPath };
  for (const client of room.clients) sseWrite(client, 'result', room.lastResult);
  res.json({ ok: true, connectedDisplays: room.clients.size });
});

app.post('/api/display/:code/reset', (req, res) => {
  const { code } = req.params;
  if (!DISPLAY_CODE_RE.test(code)) return res.status(400).json({ error: 'Invalid display code.' });

  const room = getDisplayRoom(code);
  room.lastResult = null;
  for (const client of room.clients) sseWrite(client, 'reset', {});
  res.json({ ok: true });
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Try-on proxy server listening on http://localhost:${PORT}`);
});
