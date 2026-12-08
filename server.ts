import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOOTSTRAPPED_ADMIN_EMAIL = 'shamimalam.doict@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    return {
      projectId: parsed.projectId || 'modular-robot-5hnbb',
      firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
    };
  } catch {
    return {
      projectId: 'modular-robot-5hnbb',
      firestoreDatabaseId: '(default)',
    };
  }
}

const FIREBASE_CFG = loadFirebaseAppletConfig();

let cachedCerts: Record<string, string> = {};
let cachedCertsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedCertsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new Error('Could not fetch Firebase public certificates.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedCerts = (await res.json()) as Record<string, string>;
  cachedCertsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseToken | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (!header || !payload || header.alg !== 'RS256' || !header.kid) return null;
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_CFG.projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_CFG.projectId) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (payload.email_verified !== true || !payload.email) return null;

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const valid = verifier.verify(certPem, signatureBuf);
  if (!valid) return null;

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
  };
}

async function verifyCallerIsAdmin(
  verified: VerifiedFirebaseToken,
  rawIdToken: string,
): Promise<boolean> {
  if (verified.email === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(verified.uid)) return false;
  try {
    const dbId = encodeURIComponent(FIREBASE_CFG.firestoreDatabaseId || '(default)');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CFG.projectId,
    )}/databases/${dbId}/documents/adminUsers/${encodeURIComponent(verified.uid)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${rawIdToken}` },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Read optional HMAC secret from env, or fall back to an ephemeral in-memory 32-byte key
const OTP_SECRET =
  process.env.OTP_HMAC_SECRET && process.env.OTP_HMAC_SECRET.length >= 16
    ? process.env.OTP_HMAC_SECRET
    : crypto.randomBytes(32).toString('hex');

// Session signing key for custom server-verified Admin Email+Password Bearer tokens
const ADMIN_SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.length >= 16
    ? process.env.ADMIN_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

interface ClaimedAdminCredential {
  email: string;
  salt: string;
  hashHex: string;
  claimedAt: number;
}

interface VerifiedAdminSession {
  jti: string;
  email: string;
  role: 'super_admin';
  mode: 'env' | 'claimed';
  exp: number;
}

let claimedAdminCred: ClaimedAdminCredential | null = null;
const revokedAdminJtis = new Map<string, number>();

function getConfiguredAdminEmail(): string {
  const fromEnv = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return fromEnv && fromEnv.includes('@') ? fromEnv : BOOTSTRAPPED_ADMIN_EMAIL;
}

function getEnvAdminPassword(): string {
  return process.env.ADMIN_PASSWORD?.trim() || '';
}

function hashPasswordScrypt(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString('hex'));
    });
  });
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer of equal length to keep timing uniform
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

async function verifyPasswordScrypt(password: string, salt: string, expectedHex: string): Promise<boolean> {
  const actualHex = await hashPasswordScrypt(password, salt);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signAdminSessionToken(email: string, mode: 'env' | 'claimed'): { token: string; exp: number; jti: string } {
  const now = Date.now();
  const exp = now + ADMIN_SESSION_TTL_MS;
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = {
    typ: 'admin_session_v1',
    jti,
    email: email.toLowerCase(),
    role: 'super_admin' as const,
    mode,
    iat: now,
    exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return { token: `adm.${payloadB64}.${sigB64}`, exp, jti };
}

function verifyAdminSessionToken(rawToken: string): VerifiedAdminSession | null {
  if (!rawToken.startsWith('adm.')) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (!timingSafeCompareStrings(sigB64, expectedSig)) return null;

  const parsed = decodeBase64UrlJson<{
    typ?: string;
    jti?: string;
    email?: string;
    role?: string;
    mode?: string;
    exp?: number;
  }>(payloadB64);

  if (!parsed || parsed.typ !== 'admin_session_v1') return null;
  if (!parsed.jti || !parsed.email || parsed.role !== 'super_admin') return null;
  if (parsed.mode !== 'env' && parsed.mode !== 'claimed') return null;
  if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
  if (revokedAdminJtis.has(parsed.jti)) return null;

  // If an env password is configured, revoke/reject older claimed-mode tokens
  if (getEnvAdminPassword() && parsed.mode !== 'env') return null;

  return {
    jti: parsed.jti,
    email: parsed.email.toLowerCase(),
    role: 'super_admin',
    mode: parsed.mode,
    exp: parsed.exp,
  };
}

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

// Periodically purge expired OTP records, revoked admin session JTIs, and rate-limit buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of otpStore.entries()) {
    if (now > v.expiresAt) otpStore.delete(k);
  }
  for (const [k, exp] of revokedAdminJtis.entries()) {
    if (now > exp) revokedAdminJtis.delete(k);
  }
  for (const [k, v] of rateLimits.entries()) {
    if (now > v.resetAt) rateLimits.delete(k);
  }
}, 60_000).unref();

const adminEmailPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

const adminSetupSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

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

const aiQuestionTypeEnum = z.enum([
  'mcq',
  'true_false',
  'fill_blank',
  'short_answer',
  'english_typing',
  'bangla_typing',
]);

const aiGenerateQuestionsSchema = z.object({
  command: z.string().trim().min(3).max(1500),
  category: z.string().trim().min(1).max(120),
  questionTypes: z.array(aiQuestionTypeEnum).min(1).max(6),
  count: z.number().int().min(1).max(20),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
  targetLevels: z.array(z.string().trim().min(1).max(60)).max(6).default([]),
  language: z.enum(['bn', 'en', 'mixed']).default('bn'),
  defaultMarks: z.number().min(0.5).max(100).default(1),
  defaultTimeLimitSec: z.number().int().min(10).max(1800).default(60),
  existingQuestions: z.array(z.string().trim().max(240)).max(150).default([]),
  avoidDuplicates: z.boolean().default(true),
});

function sanitizeDifficulty(val: unknown, fallback: 'easy' | 'medium' | 'hard'): 'easy' | 'medium' | 'hard' {
  if (val === 'easy' || val === 'medium' || val === 'hard') return val;
  return fallback;
}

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

  // Admin-only AI Question Generator route (accepts larger body for existing bank summary)
  app.post(
    '/api/ai/generate-questions',
    express.json({ limit: '256kb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'অনুমোদিত অ্যাডমিন লগইন প্রয়োজন।' });
        return;
      }
      const rawToken = authHeader.slice(7).trim();
      if (!rawToken || rawToken.length > 8192) {
        res.status(401).json({ error: 'অবৈধ অথেনটিকেশন টোকেন।' });
        return;
      }

      let rateActorKey = '';
      const adminSess = verifyAdminSessionToken(rawToken);
      if (adminSess) {
        rateActorKey = `adm:${adminSess.email}`;
      } else {
        let verified: VerifiedFirebaseToken | null = null;
        try {
          verified = await verifyFirebaseIdToken(rawToken);
        } catch {
          res.status(503).json({ error: 'অথেনটিকেশন যাচাই সেবায় সাময়িক সমস্যা হয়েছে।' });
          return;
        }
        if (!verified) {
          res.status(401).json({ error: 'সেশনের মেয়াদ শেষ বা অবৈধ। পুনরায় লগইন করুন।' });
          return;
        }

        const isAdmin = await verifyCallerIsAdmin(verified, rawToken);
        if (!isAdmin) {
          res.status(403).json({ error: 'শুধুমাত্র অনুমোদিত অ্যাডমিন এই এআই মডিউল ব্যবহার করতে পারবেন।' });
          return;
        }
        rateActorKey = `fb:${verified.uid}`;
      }

      const clientIp = req.ip || 'unknown';
      if (
        !checkRateLimit(`ai_q_ip:${clientIp}`, 20, 10 * 60_000) ||
        !checkRateLimit(`ai_q_actor:${rateActorKey}`, 15, 10 * 60_000)
      ) {
        res.status(429).json({
          error: 'অতিরিক্ত এআই অনুরোধ পাঠানো হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।',
        });
        return;
      }

      const parsed = aiGenerateQuestionsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'অনুরোধের তথ্য সঠিক নয়। কমান্ড, ক্যাটাগরি, প্রশ্নের ধরন ও সংখ্যা (১–২০) যাচাই করুন।',
        });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'সার্ভারে GEMINI_API_KEY কনফিগার করা নেই। পরিবেশ ভ্যারিয়েবল যাচাই করুন।',
        });
        return;
      }

      const input = parsed.data;
      const existingList =
        input.avoidDuplicates && input.existingQuestions.length > 0
          ? input.existingQuestions
              .filter((q) => q.length > 0)
              .slice(0, 120)
              .map((q, idx) => `${idx + 1}. ${q.replace(/\s+/g, ' ').slice(0, 180)}`)
              .join('\n')
          : '';

      const allowedTypesText = input.questionTypes.join(', ');
      const languageInstruction =
        input.language === 'bn'
          ? 'All questions, options, and answers MUST be in clear, professional standard Bengali (technical ICT terms like HTML, CPU, RAM, Excel, Fiverr, Upwork, WPM may remain in English). Except english_typing passages must be in English.'
          : input.language === 'en'
            ? 'All questions, options, and answers MUST be in clear English (except bangla_typing passages must be in Bengali).'
            : 'Use mostly clear professional Bengali with natural ICT terms, and include some English questions where appropriate.';

      const difficultyInstruction =
        input.difficulty === 'mixed'
          ? 'Distribute overall difficulty across easy (সহজ), medium (মধ্যম), and hard (কঠিন) smoothly.'
          : `Set overall question difficulty predominantly to "${input.difficulty}".`;

      const targetLevelsText =
        input.targetLevels.length > 0
          ? input.targetLevels.join(', ')
          : 'SSC / সমমান, HSC / সমমান, Honours / স্নাতক, Masters / স্নাতকোত্তর';

      const systemInstruction = `You are a senior ICT & Freelancing Training Examination Setter for the Upazila Information and Communication Technology Office (উপজেলা তথ্য ও যোগাযোগ প্রযুক্তি কার্যালয়, আখাউড়া, ব্রাহ্মণবাড়িয়া, বাংলাদেশ).
Create strictly accurate, unambiguous, high-quality admission screening examination questions.
Rules:
1. Return EXACTLY the requested count of questions in valid JSON matching the schema.
2. Only use question types from: [${allowedTypesText}].
3. For "mcq": provide 4 distinct, plausible options (optionA, optionB, optionC, optionD) and set correctAnswer strictly to "A", "B", "C", or "D".
4. For "true_false": set correctAnswer strictly to "TRUE" (if true / সত্য) or "FALSE" (if false / মিথ্যা). Leave optionA-D empty strings.
5. For "fill_blank": include "_____" in questionText and set correctAnswer to the concise exact missing word/phrase.
6. For "short_answer": write a clear focused question and set expectedAnswer to a concise marking guide / model answer. Leave correctAnswer empty.
7. For "english_typing": provide a realistic 25-45 word English paragraph about freelancing/ICT in typingText, set language to "en", and accuracyRequirement between 80 and 95.
8. For "bangla_typing": provide a realistic 20-40 word clean Bengali paragraph in typingText, set language to "bn", and accuracyRequirement between 80 and 95.
9. For EVERY question, thoughtfully evaluate class-level difficulty in "levelDifficulty":
   - ssc (SSC / সমমান): "easy" | "medium" | "hard"
   - hsc (HSC / সমমান): "easy" | "medium" | "hard"
   - honours (Honours / স্নাতক): "easy" | "medium" | "hard"
   - masters (Masters / স্নাতকোত্তর): "easy" | "medium" | "hard"
   Remember: a technical concept can be "hard" for SSC, "medium" for HSC, and "easy" for Honours/Masters!
10. Write "rationale" in 1 short Bengali sentence explaining the correct answer for admin review.
11. NEVER repeat, copy, or closely paraphrase any question listed in the EXISTING QUESTION BANK section below.`;

      const userPrompt = `Admin Command:
${input.command}

Configuration:
- Category: ${input.category}
- Exact Question Count: ${input.count}
- Allowed Question Types: ${allowedTypesText}
- Overall Difficulty Mode: ${input.difficulty} (${difficultyInstruction})
- Primary Target Class Levels: ${targetLevelsText}
- Language Rule: ${languageInstruction}
- Default Marks per Question: ${input.defaultMarks}
- Default Time Limit (seconds): ${input.defaultTimeLimitSec}
${
  existingList
    ? `\nEXISTING QUESTION BANK (${input.existingQuestions.length} samples — DO NOT DUPLICATE OR PARAPHRASE THESE):\n${existingList}\n`
    : '\nNo existing bank conflicts provided.'
}
Generate ${input.count} brand-new, non-duplicate questions now.`;

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      questionText: { type: Type.STRING },
                      type: {
                        type: Type.STRING,
                        enum: [
                          'mcq',
                          'true_false',
                          'fill_blank',
                          'short_answer',
                          'english_typing',
                          'bangla_typing',
                        ],
                      },
                      optionA: { type: Type.STRING },
                      optionB: { type: Type.STRING },
                      optionC: { type: Type.STRING },
                      optionD: { type: Type.STRING },
                      correctAnswer: { type: Type.STRING },
                      expectedAnswer: { type: Type.STRING },
                      typingText: { type: Type.STRING },
                      accuracyRequirement: { type: Type.NUMBER },
                      marks: { type: Type.NUMBER },
                      timeLimitSec: { type: Type.NUMBER },
                      difficulty: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
                      category: { type: Type.STRING },
                      language: { type: Type.STRING, enum: ['bn', 'en'] },
                      levelDifficulty: {
                        type: Type.OBJECT,
                        properties: {
                          ssc: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
                          hsc: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
                          honours: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
                          masters: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
                        },
                        required: ['ssc', 'hsc', 'honours', 'masters'],
                      },
                      rationale: { type: Type.STRING },
                    },
                    required: [
                      'questionText',
                      'type',
                      'difficulty',
                      'language',
                      'levelDifficulty',
                      'rationale',
                    ],
                  },
                },
              },
              required: ['questions'],
            },
          },
        });

        const rawText = (response.text || '').trim();
        if (!rawText) {
          res.status(502).json({ error: 'এআই মডেল থেকে কোনো উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।' });
          return;
        }

        let jsonOut: { questions?: unknown[] };
        try {
          jsonOut = JSON.parse(rawText) as { questions?: unknown[] };
        } catch {
          res.status(502).json({ error: 'এআই উত্তর পার্স করা যায়নি। আবার চেষ্টা করুন।' });
          return;
        }

        const rawList = Array.isArray(jsonOut.questions) ? jsonOut.questions : [];
        const allowedSet = new Set(input.questionTypes);
        const fallbackType = input.questionTypes[0];
        const fallbackDiff: 'easy' | 'medium' | 'hard' =
          input.difficulty === 'mixed' ? 'medium' : input.difficulty;

        const normalized = rawList
          .slice(0, 20)
          .map((item) => {
            const q = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            const rawType = typeof q.type === 'string' ? q.type : fallbackType;
            const typeParsed = aiQuestionTypeEnum.safeParse(rawType);
            const qType =
              typeParsed.success && allowedSet.has(typeParsed.data)
                ? typeParsed.data
                : fallbackType;

            const questionText = String(q.questionText ?? '').trim().slice(0, 2000);
            if (!questionText) return null;

            const difficulty = sanitizeDifficulty(q.difficulty, fallbackDiff);
            const rawLang = q.language === 'en' || q.language === 'bn' ? q.language : null;
            const language: 'bn' | 'en' =
              qType === 'english_typing'
                ? 'en'
                : qType === 'bangla_typing'
                  ? 'bn'
                  : rawLang || (input.language === 'en' ? 'en' : 'bn');

            const optionA = qType === 'mcq' ? String(q.optionA ?? '').trim().slice(0, 500) : '';
            const optionB = qType === 'mcq' ? String(q.optionB ?? '').trim().slice(0, 500) : '';
            const optionC = qType === 'mcq' ? String(q.optionC ?? '').trim().slice(0, 500) : '';
            const optionD = qType === 'mcq' ? String(q.optionD ?? '').trim().slice(0, 500) : '';

            let correctAnswer = String(q.correctAnswer ?? '').trim().slice(0, 1000);
            if (qType === 'mcq') {
              const upper = correctAnswer.toUpperCase().replace(/[^ABCD]/g, '').slice(0, 1);
              correctAnswer = ['A', 'B', 'C', 'D'].includes(upper) ? upper : 'A';
            } else if (qType === 'true_false') {
              const lower = correctAnswer.toLowerCase();
              correctAnswer =
                lower.includes('মিথ্যা') || lower === 'false' || lower === 'f' ? 'FALSE' : 'TRUE';
            } else if (qType === 'short_answer' || qType === 'english_typing' || qType === 'bangla_typing') {
              correctAnswer = '';
            }

            const expectedAnswer =
              qType === 'short_answer'
                ? String(q.expectedAnswer ?? '').trim().slice(0, 3000)
                : '';

            const typingText =
              qType === 'english_typing' || qType === 'bangla_typing'
                ? String(q.typingText ?? '').trim().slice(0, 3000)
                : '';

            const accRaw = Number(q.accuracyRequirement);
            const accuracyRequirement =
              qType === 'english_typing' || qType === 'bangla_typing'
                ? Number.isFinite(accRaw)
                  ? Math.min(100, Math.max(50, Math.round(accRaw)))
                  : 85
                : 85;

            const marksRaw = Number(q.marks);
            const marks =
              Number.isFinite(marksRaw) && marksRaw >= 0.5 && marksRaw <= 100
                ? Math.round(marksRaw * 2) / 2
                : input.defaultMarks;

            const timeRaw = Number(q.timeLimitSec);
            const timeLimitSec =
              Number.isFinite(timeRaw) && timeRaw >= 10 && timeRaw <= 1800
                ? Math.round(timeRaw)
                : input.defaultTimeLimitSec;

            const ld = (q.levelDifficulty && typeof q.levelDifficulty === 'object'
              ? q.levelDifficulty
              : {}) as Record<string, unknown>;

            const levelDifficultyTags: Record<string, 'easy' | 'medium' | 'hard'> = {
              'SSC / সমমান': sanitizeDifficulty(ld.ssc, difficulty),
              'HSC / সমমান': sanitizeDifficulty(ld.hsc, difficulty),
              'Honours / স্নাতক': sanitizeDifficulty(ld.honours, difficulty),
              'Masters / স্নাতকোত্তর': sanitizeDifficulty(ld.masters, difficulty),
            };

            const targetLevels =
              input.targetLevels.length > 0
                ? input.targetLevels.slice(0, 6)
                : ['SSC / সমমান', 'HSC / সমমান', 'Honours / স্নাতক', 'Masters / স্নাতকোত্তর'];

            const category =
              String(q.category ?? '').trim().slice(0, 120) || input.category;

            const rationale = String(q.rationale ?? '').trim().slice(0, 400);

            return {
              questionText,
              type: qType,
              optionA,
              optionB,
              optionC,
              optionD,
              correctAnswer,
              expectedAnswer,
              typingText,
              accuracyRequirement,
              marks,
              timeLimitSec,
              difficulty,
              category,
              language,
              targetLevels,
              levelDifficultyTags,
              rationale,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        if (normalized.length === 0) {
          res.status(502).json({ error: 'বৈধ কোনো প্রশ্ন তৈরি হয়নি। কমান্ড পরিবর্তন করে আবার চেষ্টা করুন।' });
          return;
        }

        res.json({
          questions: normalized,
          model: 'gemini-4-hydrogen',
          checkedExistingCount: input.avoidDuplicates ? input.existingQuestions.length : 0,
        });
      } catch (err: unknown) {
        const status =
          typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 502;
        if (status === 429) {
          res.status(429).json({
            error: 'এআই সেবার সাময়িক সীমা পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          });
          return;
        }
        console.error('AI question generation failed:', err);
        res.status(status >= 400 && status < 600 ? status : 502).json({
          error: 'এআই প্রশ্ন তৈরি করতে ব্যর্থ হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
        });
      }
    },
  );

  app.use(express.json({ limit: '64kb' }));

  // Authoritative server UTC clock to protect exam timers against client clock skew
  app.get('/api/server-time', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTimeMs: Date.now(),
      iso: new Date().toISOString(),
    });
  });

  // ==================== SERVER-SIDE ADMIN EMAIL+PASSWORD AUTH ====================

  app.get('/api/admin/auth/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const hasEnv = Boolean(getEnvAdminPassword());
    const mode: 'env' | 'claimed' | 'unconfigured' = hasEnv
      ? 'env'
      : claimedAdminCred
        ? 'claimed'
        : 'unconfigured';
    res.json({
      configured: mode !== 'unconfigured',
      mode,
      adminEmail: getConfiguredAdminEmail(),
    });
  });

  // One-time first-run bootstrap claim (locks immediately after first claim or when ADMIN_PASSWORD env is set)
  app.post('/api/admin/auth/setup', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (getEnvAdminPassword() || claimedAdminCred) {
      res.status(403).json({
        error: 'অ্যাডমিন পাসওয়ার্ড ইতিমধ্যেই কনফিগার করা আছে। অনুগ্রহ করে লগইন করুন।',
      });
      return;
    }

    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`adm_setup_ip:${clientIp}`, 8, 15 * 60_000)) {
      res.status(429).json({
        error: 'অতিরিক্ত চেষ্টা করা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const parsed = adminSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'সঠিক ই-মেইল এবং কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড প্রদান করুন।',
      });
      return;
    }

    const expectedEmail = getConfiguredAdminEmail();
    const submittedEmail = parsed.data.email.trim().toLowerCase();
    if (!timingSafeCompareStrings(submittedEmail, expectedEmail)) {
      res.status(403).json({
        error: `শুধুমাত্র অনুমোদিত অ্যাডমিন ই-মেইল (${expectedEmail}) দিয়ে প্রাথমিক পাসওয়ার্ড সেট করা যাবে।`,
      });
      return;
    }

    try {
      const salt = crypto.randomBytes(16).toString('hex');
      const hashHex = await hashPasswordScrypt(parsed.data.password, salt);
      // Re-check atomically after async scrypt in case of concurrent requests
      if (getEnvAdminPassword() || claimedAdminCred) {
        res.status(403).json({
          error: 'অ্যাডমিন পাসওয়ার্ড ইতিমধ্যেই কনফিগার করা হয়েছে। অনুগ্রহ করে লগইন করুন।',
        });
        return;
      }
      claimedAdminCred = {
        email: expectedEmail,
        salt,
        hashHex,
        claimedAt: Date.now(),
      };
      const session = signAdminSessionToken(expectedEmail, 'claimed');
      res.status(201).json({
        token: session.token,
        email: expectedEmail,
        role: 'super_admin',
        mode: 'claimed',
        expiresAt: session.exp,
      });
    } catch {
      res.status(500).json({ error: 'পাসওয়ার্ড সংরক্ষণে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
    }
  });

  app.post('/api/admin/auth/login', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const envPassword = getEnvAdminPassword();
    if (!envPassword && !claimedAdminCred) {
      res.status(409).json({
        code: 'SETUP_REQUIRED',
        error: 'প্রথমে অ্যাডমিন পাসওয়ার্ড সেট করুন অথবা সার্ভারের Secrets-এ ADMIN_PASSWORD যুক্ত করুন।',
      });
      return;
    }

    const clientIp = req.ip || 'unknown';
    const parsed = adminEmailPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'সঠিক ই-মেইল ও পাসওয়ার্ড প্রদান করুন।' });
      return;
    }

    const submittedEmail = parsed.data.email.trim().toLowerCase();
    if (
      !checkRateLimit(`adm_login_ip:${clientIp}`, 12, 15 * 60_000) ||
      !checkRateLimit(`adm_login_email:${submittedEmail}`, 8, 15 * 60_000)
    ) {
      res.status(429).json({
        error: 'অতিরিক্ত ভুল লগইন চেষ্টা করা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const expectedEmail = getConfiguredAdminEmail();
    const emailMatches = timingSafeCompareStrings(submittedEmail, expectedEmail);

    let passwordMatches = false;
    let mode: 'env' | 'claimed' = 'claimed';
    try {
      if (envPassword) {
        mode = 'env';
        // Hash both inputs with a per-request salt using scrypt for uniform timing
        const compareSalt = crypto.randomBytes(16).toString('hex');
        const [aHex, bHex] = await Promise.all([
          hashPasswordScrypt(parsed.data.password, compareSalt),
          hashPasswordScrypt(envPassword, compareSalt),
        ]);
        passwordMatches = crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
      } else if (claimedAdminCred) {
        mode = 'claimed';
        passwordMatches = await verifyPasswordScrypt(
          parsed.data.password,
          claimedAdminCred.salt,
          claimedAdminCred.hashHex,
        );
      }
    } catch {
      res.status(500).json({ error: 'লগইন যাচাইয়ে সাময়িক সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
      return;
    }

    if (!emailMatches || !passwordMatches) {
      res.status(401).json({ error: 'ই-মেইল অথবা পাসওয়ার্ড সঠিক নয়।' });
      return;
    }

    const session = signAdminSessionToken(expectedEmail, mode);
    res.json({
      token: session.token,
      email: expectedEmail,
      role: 'super_admin',
      mode,
      expiresAt: session.exp,
    });
  });

  app.get('/api/admin/auth/me', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = verifyAdminSessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'অ্যাডমিন সেশনের মেয়াদ শেষ বা অবৈধ।' });
      return;
    }
    res.json({
      email: session.email,
      role: session.role,
      mode: session.mode,
      expiresAt: session.exp,
    });
  });

  app.post('/api/admin/auth/change-password', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = verifyAdminSessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'অনুমোদিত অ্যাডমিন লগইন প্রয়োজন।' });
      return;
    }
    if (getEnvAdminPassword()) {
      res.status(400).json({
        error: 'পাসওয়ার্ড বর্তমানে সার্ভার Secrets (ADMIN_PASSWORD) থেকে নিয়ন্ত্রিত হচ্ছে। পরিবর্তন করতে Secrets আপডেট করুন।',
      });
      return;
    }
    if (!claimedAdminCred) {
      res.status(400).json({ error: 'কোনো সংরক্ষিত পাসওয়ার্ড পাওয়া যায়নি।' });
      return;
    }
    const parsed = adminChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।' });
      return;
    }
    const ok = await verifyPasswordScrypt(
      parsed.data.currentPassword,
      claimedAdminCred.salt,
      claimedAdminCred.hashHex,
    );
    if (!ok) {
      res.status(401).json({ error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' });
      return;
    }
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHashHex = await hashPasswordScrypt(parsed.data.newPassword, newSalt);
    claimedAdminCred = {
      email: claimedAdminCred.email,
      salt: newSalt,
      hashHex: newHashHex,
      claimedAt: Date.now(),
    };
    revokedAdminJtis.set(session.jti, session.exp);
    const nextSession = signAdminSessionToken(claimedAdminCred.email, 'claimed');
    res.json({
      token: nextSession.token,
      email: claimedAdminCred.email,
      role: 'super_admin',
      mode: 'claimed',
      expiresAt: nextSession.exp,
    });
  });

  app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = verifyAdminSessionToken(token);
    if (session) {
      revokedAdminJtis.set(session.jti, session.exp);
    }
    res.json({ ok: true });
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
