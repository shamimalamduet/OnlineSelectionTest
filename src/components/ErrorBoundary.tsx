import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_CONSOLE_DATA_URL } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'অপ্রত্যাশিত ত্রুটি ঘটেছে।';
    const isQuota =
      raw.toLowerCase().includes('quota exceeded') || raw.includes('RESOURCE_EXHAUSTED');
    return {
      hasError: true,
      message: raw,
      isQuota,
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-lg bg-red-50 text-red-700 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">
            {this.state.isQuota
              ? 'দৈনিক ডাটাবেস কোটা অতিক্রম করেছে'
              : 'সিস্টেমে সাময়িক ত্রুটি ঘটেছে'}
          </h1>
          <p className="text-sm text-slate-600 mb-6 leading-relaxed">
            {this.state.isQuota
              ? 'Firestore ফ্রি টিয়ারের দৈনিক কোটা পূর্ণ হয়েছে। আগামীকাল (Pacific মধ্যরাতে) কোটা স্বয়ংক্রিয়ভাবে রিসেট হবে অথবা Firebase Console থেকে প্ল্যান আপগ্রেড করতে পারবেন।'
              : 'অনুরোধটি প্রক্রিয়া করার সময় একটি সমস্যা দেখা দিয়েছে। অনুগ্রহ করে পৃষ্ঠাটি পুনরায় লোড করুন অথবা সঠিক অ্যাকাউন্ট দিয়ে লগইন করুন।'}
          </p>
          {this.state.isQuota && (
            <a
              href={FIREBASE_CONSOLE_DATA_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-block mb-4 text-sm font-semibold text-[#0F294A] underline"
            >
              Firebase Console-এ ডাটাবেস কোটা দেখুন
            </a>
          )}
          <div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              পুনরায় লোড করুন
            </button>
          </div>
        </div>
      </div>
    );
  }
}
