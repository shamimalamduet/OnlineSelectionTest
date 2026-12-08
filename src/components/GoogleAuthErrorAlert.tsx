import { AlertCircle, Copy, ExternalLink } from 'lucide-react';
import {
  FIREBASE_CONSOLE_AUTH_DOMAINS_URL,
  type AuthErrorDetail,
} from '../lib/firebase';
import { useApp } from '../context/AppContext';

interface GoogleAuthErrorAlertProps {
  error: AuthErrorDetail | null;
  onDismiss?: () => void;
}

export function GoogleAuthErrorAlert({ error, onDismiss }: GoogleAuthErrorAlertProps) {
  const { notify } = useApp();

  if (!error || error.silent) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  const copyHostname = async () => {
    if (!error.hostname) return;
    try {
      await navigator.clipboard.writeText(error.hostname);
      notify('ডোমেইন নাম কপি করা হয়েছে।', 'success');
    } catch {
      notify('কপি করা সম্ভব হয়নি। অনুগ্রহ করে ম্যানুয়ালি কপি করুন।', 'warning');
    }
  };

  const toneClasses =
    error.severity === 'warning'
      ? 'border-amber-200 bg-amber-50 text-amber-950'
      : 'border-red-200 bg-red-50 text-red-900';

  return (
    <div
      role="alert"
      className={`mt-5 rounded-lg border p-4 text-left text-xs leading-relaxed ${toneClasses}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1.5">
            <p className="font-semibold">{error.message}</p>
            {error.code && error.code !== 'auth/unknown' && (
              <p className="font-mono text-[11px] opacity-80">ত্রুটি কোড: {error.code}</p>
            )}
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-xs opacity-70 hover:opacity-100 shrink-0 px-1"
            aria-label="বার্তা বন্ধ করুন"
          >
            ✕
          </button>
        )}
      </div>

      {error.showAuthorizedDomainHelp && error.hostname && (
        <div className="mt-3 space-y-2 rounded border border-red-200/80 bg-white/80 p-2.5 text-slate-800">
          <p className="text-[11px]">
            Firebase Console &rarr; Authentication &rarr; Settings &rarr;{' '}
            <strong>Authorized domains</strong>-এ নিচের ডোমেইনটি যুক্ত করুন:
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <code className="break-all font-mono text-[11px] font-semibold text-[#0F294A]">
              {error.hostname}
            </code>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyHostname()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3 w-3" />
                কপি
              </button>
              <a
                href={FIREBASE_CONSOLE_AUTH_DOMAINS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded bg-[#0F294A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#173B66]"
              >
                Firebase Console
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      )}

      {error.showOpenInNewTab && currentUrl && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <a
            href={currentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#173B66]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            নতুন ট্যাবে পোর্টাল খুলুন
          </a>
          <span className="text-[11px] opacity-80">
            নতুন ট্যাবে খুললে ব্রাউজার পপ-আপ ও Google লগইন স্বাভাবিকভাবে কাজ করে।
          </span>
        </div>
      )}
    </div>
  );
}
