import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface AdminEmailLoginGateProps {
  logoSrc: string;
  onBackToPortal: () => void;
}

export function AdminEmailLoginGate({ logoSrc, onBackToPortal }: AdminEmailLoginGateProps) {
  const { settings, adminAuthStatus, setupAdminPassword, loginAdminWithEmail } = useApp();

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

  const isSetupMode = adminAuthStatus.loaded && !adminAuthStatus.configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('অনুগ্রহ করে সঠিক ই-মেইল ঠিকানা লিখুন।');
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
        const res = await setupAdminPassword(cleanEmail, password);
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
      const res = await loginAdminWithEmail(cleanEmail, password);
      if (!res.ok) {
        setErrorMsg(res.error || 'ই-মেইল অথবা পাসওয়ার্ড সঠিক নয়।');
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

        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 leading-relaxed">
          {isSetupMode ? (
            <>
              প্রথমবার প্রবেশের জন্য অনুমোদিত অ্যাডমিন ই-মেইল (
              <span className="font-mono font-semibold text-slate-800">
                {adminAuthStatus.adminEmail}
              </span>
              )-এর বিপরীতে আপনার পাসওয়ার্ড নির্ধারণ করুন। স্থায়ী ব্যবহারের জন্য Settings &rarr; Secrets-এ{' '}
              <span className="font-mono font-semibold text-slate-800">ADMIN_PASSWORD</span> সংরক্ষণ
              করুন।
            </>
          ) : (
            <>
              শুধুমাত্র অনুমোদিত অ্যাডমিন ই-মেইল ও পাসওয়ার্ড দিয়ে ড্যাশবোর্ডে প্রবেশ করা যাবে।
              পাসওয়ার্ডটি সার্ভার-সাইডে যাচাই করা হয়।
            </>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="admin-email"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              অ্যাডমিন ই-মেইল ঠিকানা
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="admin-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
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
              <span>{errorMsg}</span>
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
                : 'ই-মেইল দিয়ে লগইন করুন'}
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
