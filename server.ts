import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Read optional HMAC secret from env, or fall back to an ephemeral in-memory 32-byte key
const OTP_SECRET =
  process.env.OTP_HMAC_SECRET && process.env.OTP_HMAC_SECRET.length >= 16
    ? process.env.OTP_HMAC_SECRET
    : crypto.randomBytes(32).toString('hex');

interface OtpRecord {
  hash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  applicantId: string;
  examId: string;
  verified: boolean;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const otpStore = new Map<string, OtpRecord>();
const rateLimits = new Map<string, RateBucket>();

function normalizeBdMobile(raw: string): string | null {
  const digits = raw
    .replace(/[০-৯]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6))
    .replace(/\D/g, '');
  let normalized = digits;
  if (normalized.startsWith('8801') && normalized.length === 13) {
    normalized = normalized.slice(2);
  } else if (normalized.startsWith('008801') && normalized.length === 15) {
    normalized = normalized.slice(4);
  } else if (normalized.startsWith('1') && normalized.length === 10) {
    normalized = '0' + normalized;
  }
  return /^01[3-9]\d{8}$/.test(normalized) ? normalized : null;
}

function hashOtp(otp: string, salt: string): string {
  return crypto.createHmac('sha256', OTP_SECRET).update(`${salt}:${otp}`).digest('hex');
}

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateLimits.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

// Periodically purge expired OTP records and rate-limit buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of otpStore.entries()) {
    if (now > v.expiresAt) otpStore.delete(k);
  }
  for (const [k, v] of rateLimits.entries()) {
    if (now > v.resetAt) rateLimits.delete(k);
  }
}, 60_000).unref();

const otpRequestSchema = z.object({
  mobile: z.string().min(10).max(25),
  applicantId: z.string().regex(/^[a-zA-Z0-9_-]{3,64}$/),
  examId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
});

const otpVerifySchema = z.object({
  mobile: z.string().min(10).max(25),
  applicantId: z.string().regex(/^[a-zA-Z0-9_-]{3,64}$/),
  examId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
  code: z.string().regex(/^\d{6}$/),
});

function isSafeHttpsGatewayUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Authoritative server UTC clock to protect exam timers against client clock skew
  app.get('/api/server-time', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTimeMs: Date.now(),
      iso: new Date().toISOString(),
    });
  });

  // Request 6-digit Mobile OTP before starting an examination
  app.post('/api/otp/request', async (req: Request, res: Response) => {
    const parsed = otpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'সঠিক মোবাইল নম্বর ও আবেদন তথ্য প্রদান করুন।' });
      return;
    }

    const normalized = normalizeBdMobile(parsed.data.mobile);
    if (!normalized) {
      res.status(400).json({ error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' });
      return;
    }

    const clientIp = req.ip || 'unknown';
    if (
      !checkRateLimit(`otp_req_ip:${clientIp}`, 12, 10 * 60_000) ||
      !checkRateLimit(`otp_req_mob:${normalized}`, 5, 10 * 60_000)
    ) {
      res.status(429).json({
        error: 'অতিরিক্ত OTP অনুরোধ করা হয়েছে। অনুগ্রহ করে ১০ মিনিট পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const salt = crypto.randomBytes(16).toString('hex');
    const key = `${parsed.data.examId}:${parsed.data.applicantId}:${normalized}`;
    const expiresAt = Date.now() + 5 * 60_000;

    otpStore.set(key, {
      hash: hashOtp(code, salt),
      salt,
      expiresAt,
      attempts: 0,
      applicantId: parsed.data.applicantId,
      examId: parsed.data.examId,
      verified: false,
    });

    const smsUrl = process.env.SMS_API_URL?.trim() || '';
    const smsKey = process.env.SMS_API_KEY?.trim() || '';
    const senderId = process.env.SMS_SENDER_ID?.trim() || 'ICT-OFFICE';

    if (smsUrl && smsKey && isSafeHttpsGatewayUrl(smsUrl)) {
      try {
        const message = `আপনার অনলাইন বাছাই পরীক্ষার OTP কোড: ${code} (মেয়াদ ৫ মিনিট)। উপজেলা আইসিটি কার্যালয়, আখাউড়া।`;
        const gwRes = await fetch(smsUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${smsKey}` },
          body: JSON.stringify({ to: `88${normalized}`, sender_id: senderId, message }),
          signal: AbortSignal.timeout(8000),
        });
        if (!gwRes.ok) {
          res.status(502).json({ error: 'SMS গেটওয়ে থেকে কোড পাঠাতে ব্যর্থ হয়েছে। পরে চেষ্টা করুন।' });
          return;
        }
        res.json({
          sent: true,
          deliveryMode: 'sms',
          expiresInSec: 300,
          maskedMobile: `${normalized.slice(0, 3)}*****${normalized.slice(-3)}`,
        });
        return;
      } catch {
        res.status(502).json({ error: 'SMS সার্ভারে সংযোগ স্থাপন করা যায়নি।' });
        return;
      }
    }

    // Sandbox delivery mode when no external SMS gateway secret is configured
    res.json({
      sent: true,
      deliveryMode: 'preview_sandbox',
      expiresInSec: 300,
      maskedMobile: `${normalized.slice(0, 3)}*****${normalized.slice(-3)}`,
      previewCode: code,
    });
  });

  // Verify 6-digit Mobile OTP
  app.post('/api/otp/verify', (req: Request, res: Response) => {
    const parsed = otpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: '৬ ডিজিটের সঠিক OTP কোড প্রদান করুন।' });
      return;
    }

    const normalized = normalizeBdMobile(parsed.data.mobile);
    if (!normalized) {
      res.status(400).json({ error: 'অবৈধ মোবাইল নম্বর।' });
      return;
    }

    const key = `${parsed.data.examId}:${parsed.data.applicantId}:${normalized}`;
    const record = otpStore.get(key);
    if (!record) {
      res.status(400).json({ error: 'OTP পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে। নতুন OTP পাঠান।' });
      return;
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(key);
      res.status(400).json({ error: 'OTP কোডের মেয়াদ শেষ হয়ে গেছে। নতুন OTP পাঠান।' });
      return;
    }

    if (record.attempts >= 5) {
      otpStore.delete(key);
      res.status(429).json({ error: 'অতিরিক্ত ভুল কোড দেওয়া হয়েছে। নতুন OTP সংগ্রহ করুন।' });
      return;
    }

    const expectedBuf = Buffer.from(record.hash, 'hex');
    const actualBuf = Buffer.from(hashOtp(parsed.data.code, record.salt), 'hex');
    const isMatch =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!isMatch) {
      record.attempts += 1;
      res.status(400).json({
        error: `ভুল OTP কোড। অবশিষ্ট চেষ্টা: ${Math.max(0, 5 - record.attempts)} বার।`,
      });
      return;
    }

    otpStore.delete(key);
    const verifiedAt = Date.now();
    const verificationToken = crypto
      .createHmac('sha256', OTP_SECRET)
      .update(`${key}:${verifiedAt}`)
      .digest('hex')
      .slice(0, 32);

    res.json({
      verified: true,
      verifiedAt,
      verificationToken,
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
