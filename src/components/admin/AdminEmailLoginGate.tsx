import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface AdminEmailLoginGateProps {
  logoSrc: string;
  onBackToPortal: () => void;
}

export function AdminEmailLoginGate({ logoSrc, onBackToPortal }: AdminEmailLoginGateProps) {
  const { settings, adminAuthStatus, refreshAdminAuthStatus, setupAdminPassword, loginAdminWithEmail } = useApp();

  const [email, setEmail] = useState(adminAuthStatus.adminEmail || 'shamimalam.doict@gmail.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (adminAuthStatus.adminEmail) {
      setEmail(adminAuthStatus.adminEmail);
    }
  }, [adminAuthStatus.adminEmail]);

  const isBackendUnreachable = Boolean(adminAuthStatus.backendUnreachable);
  const isServerlessEnvMissing = Boolean(adminAuthStatus.serverlessEnvRequired);
  const isSetupMode =
    adminAuthStatus.loaded &&
    !adminAuthStatus.configured &&
    !isBackendUnreachable &&
    !isServerlessEnvMissing;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanAdminId = email.trim().toLowerCase();
    if (!cleanAdminId || cleanAdminId.length < 3) {
      setErrorMsg('অনুগ্রহ করে সঠিক অ্যাডমিন আইডি লিখুন।');
      return;
    }

    if (isSetupMode) {
      if (password.length < 8) {
        setErrorMsg('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('পাসওয়ার্ড এবং নিশ্চিতকরণ পাসওয়ার্ড মেলেনি।');
        return;
      }
      setSubmitting(true);
      try {
        const res = await setupAdminPassword(cleanAdminId, password);
        if (!res.ok) {
          setErrorMsg(res.error || 'পাসওয়ার্ড সেট করা যায়নি।');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg('অনুগ্রহ করে পাসওয়ার্ড লিখুন।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginAdminWithEmail(cleanAdminId, password);
      if (!res.ok) {
        setErrorMsg(res.error || 'অ্যাডমিন আইডি অথবা পাসওয়ার্ড সঠিক নয়।');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!adminAuthStatus.loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-[#0F294A] border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">অ্যাডমিন লগইন প্রস্তুত করা হচ্ছে...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6F9] px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src={logoSrc}
            alt="দাপ্তরিক লোগো"
            className="mb-3 h-16 w-16 rounded-full border border-slate-200 object-cover"
          />
          <p className="text-xs font-semibold text-slate-500">{settings.officeName}</p>
          <h1 className="mt-1 text-xl font-bold text-[#0F294A]">
            {isSetupMode ? 'অ্যাডমিন পাসওয়ার্ড সেটআপ' : 'দাপ্তরিক অ্যাডমিন লগইন'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">{settings.location}</p>
        </div>

        {isBackendUnreachable ? (
          <div
            role="alert"
            className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 leading-relaxed space-y-2"
          >
            <p className="font-semibold">ব্যাকএন্ড API সার্ভারের সাথে সংযোগ করা যাচ্ছে না।</p>
            <p>
              হোস্টিং সার্ভার (যেমন Vercel Serverless Function) চালু আছে কিনা এবং সর্বশেষ কোড ডিপ্লয়
              করা হয়েছে কিনা যাচাই করুন।
            </p>
            <button
              type="button"
              onClick={() => void refreshAdminAuthStatus()}
              className="inline-flex items-center rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              পুনরায় যাচাই করুন
            </button>
          </div>
        ) : isServerlessEnvMissing ? (
          <div
            role="alert"
            className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 leading-relaxed space-y-1.5"
          >
            <p className="font-semibold">Vercel এনভায়রনমেন্ট ভ্যারিয়েবল সেট করা হয়নি।</p>
            <p>
              <strong>Vercel Dashboard &rarr; Project Settings &rarr; Environment Variables</strong>-এ{' '}
              <span className="font-mono font-semibold">ADMIN_EMAIL</span>,{' '}
              <span className="font-mono font-semibold">ADMIN_PASSWORD</span> এবং{' '}
              <span className="font-mono font-semibold">GEMINI_API_KEY</span> যুক্ত করে{' '}
              <strong>Redeploy</strong> করুন।
            </p>
          </div>
        ) : (
          <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 leading-relaxed">
            {isSetupMode ? (
              <>
                প্রথমবার প্রবেশের জন্য অনুমোদিত অ্যাডমিন আইডি (
                <span className="font-mono font-semibold text-slate-800">
                  {adminAuthStatus.adminEmail}
                </span>
                )-এর বিপরীতে আপনার পাসওয়ার্ড নির্ধারণ করুন। স্থায়ী ব্যবহারের জন্য Settings &rarr; Secrets-এ{' '}
                <span className="font-mono font-semibold text-slate-800">ADMIN_PASSWORD</span> সংরক্ষণ
                করুন।
              </>
            ) : (
              <>
                শুধুমাত্র অনুমোদিত <strong>অ্যাডমিন আইডি</strong> ও পাসওয়ার্ড দিয়ে ড্যাশবোর্ডে প্রবেশ
                করা যাবে। এটি সাধারণ ইউজার বা শিক্ষার্থী ই-মেইল লগইন থেকে সম্পূর্ণ পৃথক।
              </>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="admin-id"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              অ্যাডমিন আইডি (Admin ID)
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="admin-id"
                type="text"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="shamimalam.doict@gmail.com"
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              {isSetupMode ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)' : 'পাসওয়ার্ড'}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {isSetupMode && (
            <div>
              <label
                htmlFor="admin-password-confirm"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                পাসওয়ার্ড নিশ্চিত করুন
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="পুনরায় পাসওয়ার্ড লিখুন"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="space-y-1">
                <p className="font-medium">{errorMsg}</p>
                {!isSetupMode && adminAuthStatus.mode === 'env' && (
                  <p className="text-[11px] text-red-700/90 leading-relaxed">
                    সার্ভার বর্তমানে Settings &rarr; Secrets-এ সংরক্ষিত{' '}
                    <span className="font-mono font-semibold">ADMIN_PASSWORD</span> ও{' '}
                    <span className="font-mono font-semibold">ADMIN_EMAIL</span> (
                    <span className="font-mono">{adminAuthStatus.adminEmail}</span>) দিয়ে যাচাই করছে।
                    বড়/ছোট হাতের অক্ষর, বাড়তি স্পেস বা বাংলা দাড়ি (।) ছাড়া হুবহু মান সংরক্ষিত আছে
                    কিনা যাচাই করুন।
                  </p>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#163963] disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting
              ? 'যাচাই করা হচ্ছে...'
              : isSetupMode
                ? 'পাসওয়ার্ড সেট করুন ও প্রবেশ করুন'
                : 'অ্যাডমিন আইডি দিয়ে লগইন করুন'}
          </button>
        </form>

        <button
          type="button"
          onClick={onBackToPortal}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          আবেদনকারী পোর্টালে ফিরে যান
        </button>
      </div>
    </div>
  );
}
