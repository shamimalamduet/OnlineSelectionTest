import type { Timestamp } from 'firebase/firestore';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

export function toEnDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
}

export function normalizeBdMobile(raw: string): string | null {
  const digits = toEnDigits(raw || '').replace(/\D/g, '');
  let cleaned = digits;
  if (cleaned.startsWith('008801') && cleaned.length === 15) {
    cleaned = cleaned.slice(4);
  } else if (cleaned.startsWith('8801') && cleaned.length === 13) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('1') && cleaned.length === 10) {
    cleaned = '0' + cleaned;
  }
  return /^01[3-9]\d{8}$/.test(cleaned) ? cleaned : null;
}

export function generateApplicantId(): string {
  const year = new Date().getFullYear();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  let suffix = '';
  for (let i = 0; i < arr.length; i++) {
    suffix += chars[arr[i] % chars.length];
  }
  return `AKH-${year}-${suffix}`;
}

export function generateDocId(prefix: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  let token = '';
  for (let i = 0; i < arr.length; i++) {
    token += chars[arr[i] % chars.length];
  }
  return `${prefix}_${Date.now().toString(36)}_${token}`;
}

export function formatDurationSec(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationBn(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${toBnDigits(secs)} সেকেন্ড`;
  return `${toBnDigits(mins)} মি. ${toBnDigits(secs)} সে.`;
}

export function formatTimestampBn(ts?: Timestamp | Date | null): string {
  if (!ts) return '—';
  const date = ts instanceof Date ? ts : typeof ts.toDate === 'function' ? ts.toDate() : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('bn-BD', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateBn(isoDate?: string): string {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return toBnDigits(isoDate);
  return new Intl.DateTimeFormat('bn-BD', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d);
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    const j = rand[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Resizes and compresses a passport-size photo strictly under 42KB JPEG data URL
 * so it complies with Firestore schema bounds and keeps queries fast.
 */
export async function compressPassportPhoto(
  file: File,
  maxWidth = 220,
  maxHeight = 270
): Promise<string> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error('শুধুমাত্র JPG, PNG অথবা WebP ফরম্যাটের ছবি আপলোড করা যাবে।');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('ছবির আকার সর্বোচ্চ ৫ মেগাবাইট হতে পারবে।');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ছবিটি পড়া সম্ভব হয়নি। অন্য ছবি নির্বাচন করুন।'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
    const w = Math.max(60, Math.round(img.width * scale));
    const h = Math.max(60, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ব্রাউজার ছবি প্রক্রিয়াকরণে ব্যর্থ হয়েছে।');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    for (const quality of [0.82, 0.7, 0.58, 0.45, 0.32]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= 44000) {
        return dataUrl;
      }
    }
    throw new Error('ছবিটি অত্যন্ত বড়। অনুগ্রহ করে কম রেজোলিউশনের পাসপোর্ট ছবি দিন।');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Fetch authoritative UTC time offset from server to guard against browser clock skew.
 */
export async function fetchServerClockOffsetMs(): Promise<number> {
  try {
    const t0 = Date.now();
    const res = await fetch('/api/server-time', { cache: 'no-store' });
    if (!res.ok) return 0;
    const data = (await res.json()) as { serverTimeMs?: number };
    const t1 = Date.now();
    if (typeof data.serverTimeMs !== 'number') return 0;
    const midpoint = (t0 + t1) / 2;
    return data.serverTimeMs - midpoint;
  } catch {
    return 0;
  }
}

export function normalizeCompareText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('/assets/')) return true;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
