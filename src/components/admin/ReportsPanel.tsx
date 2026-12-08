import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { Download, FileSpreadsheet, Printer, ShieldCheck } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import {
  downloadSampleQuestionTemplate,
  exportApplicantsToExcel,
  exportQuestionsToExcel,
  exportResultsToCsv,
  exportResultsToExcel,
} from '../../lib/excel';
import { formatTimestampBn, toBnDigits } from '../../lib/utils';
import type { Applicant, AuditLog, QuestionWithKey, ResultDoc } from '../../types';
import { PrintableMeritSheet } from '../PrintableResultCard';

interface ReportsPanelProps {
  applicants: Applicant[];
  results: ResultDoc[];
  questions: QuestionWithKey[];
}

export function ReportsPanel({ applicants, results, questions }: ReportsPanelProps) {
  const { firebaseAdminReady, settings, formConfig, scoringConfig } = useApp();
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [printMode, setPrintMode] = useState<'all' | 'selected' | null>(null);

  useEffect(() => {
    if (!firebaseAdminReady) {
      setAuditLogs([]);
      setLoadingAudit(false);
      return;
    }
    setLoadingAudit(true);
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'auditLogs'), orderBy('timestamp', 'desc'), limit(80))
        );
        setAuditLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
        );
      } catch {
        setAuditLogs([]);
      } finally {
        setLoadingAudit(false);
      }
    })();
  }, [firebaseAdminReady]);

  const liveResults = useMemo(
    () =>
      results
        .filter((r) => !r.isTestMode)
        .sort((a, b) => b.obtainedMarks - a.obtainedMarks),
    [results]
  );

  const selectedResults = useMemo(
    () => liveResults.filter((r) => r.selectionStatus === 'selected'),
    [liveResults]
  );

  const approvedApplicants = useMemo(
    () =>
      applicants.filter(
        (a) => a.status === 'approved' || a.status === 'shortlisted' || a.status === 'selected'
      ),
    [applicants]
  );

  const applicantsMap = useMemo(() => {
    const m = new Map<string, Applicant>();
    applicants.forEach((a) => m.set(a.applicantId, a));
    return m;
  }, [applicants]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0F294A]">রিপোর্ট ও ডাউনলোড কেন্দ্র</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          আবেদনকারী, প্রশ্নব্যাংক, পূর্ণাঙ্গ মেধাতালিকা (Excel/CSV/বাংলা PDF) এবং অপরিবর্তনীয়
          প্রশাসনিক অডিট লগ।
        </p>
      </div>

      {/* Export Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <ReportCard
          title="সকল আবেদনকারীর পূর্ণাঙ্গ তালিকা"
          desc={`মোট ${toBnDigits(applicants.length)} জন আবেদনকারীর ব্যক্তিগত, শিক্ষাগত, ১৫টি কম্পিউটার দক্ষতা ও ৭টি অঙ্গীকারসহ এক্সেল রিপোর্ট।`}
          actionLabel="Excel ডাউনলোড (.xlsx)"
          disabled={applicants.length === 0}
          onClick={() => void exportApplicantsToExcel(applicants, { formConfig, scoringConfig })}
        />
        <ReportCard
          title="অনুমোদিত পরীক্ষার্থীদের তালিকা"
          desc={`পরীক্ষার জন্য অনুমোদিত ও সংক্ষিপ্ত তালিকাভুক্ত ${toBnDigits(approvedApplicants.length)} জন প্রার্থীর তালিকা।`}
          actionLabel="Excel ডাউনলোড (.xlsx)"
          disabled={approvedApplicants.length === 0}
          onClick={() =>
            void exportApplicantsToExcel(approvedApplicants, { formConfig, scoringConfig })
          }
        />
        <ReportCard
          title="পূর্ণাঙ্গ ফলাফল ও মেধাতালিকা (Excel)"
          desc={`মোট ${toBnDigits(liveResults.length)} জনের আবেদন তথ্য, শিক্ষাগত যোগ্যতা, দক্ষতা, নম্বর, টাইপিং WPM, নিয়ম ভঙ্গ ও নির্বাচন অবস্থা।`}
          actionLabel="Excel ডাউনলোড (.xlsx)"
          disabled={liveResults.length === 0}
          onClick={() => void exportResultsToExcel(liveResults, applicantsMap)}
        />
        <ReportCard
          title="ফলাফল তালিকা (CSV — UTF-8)"
          desc="ডেটা বিশ্লেষণ বা সরকারি পোর্টালে আপলোডের জন্য বাংলা UTF-8 CSV ফরম্যাট।"
          actionLabel="CSV ডাউনলোড (.csv)"
          disabled={liveResults.length === 0}
          onClick={() => exportResultsToCsv(liveResults)}
        />
        <ReportCard
          title="দাপ্তরিক ফলাফল শিট (বাংলা PDF / প্রিন্ট)"
          desc="উপজেলা নির্বাহী অফিসার ও সহকারী প্রোগ্রামারের স্বাক্ষরসহ A4 Landscape ভেক্টর বাংলা প্রিন্ট শিট।"
          actionLabel="PDF / প্রিন্ট খুলুন"
          icon="print"
          disabled={liveResults.length === 0}
          onClick={() => setPrintMode('all')}
        />
        <ReportCard
          title="চূড়ান্ত নির্বাচিত প্রশিক্ষণার্থী তালিকা"
          desc={`মোট ${toBnDigits(selectedResults.length)} জন নির্বাচিত প্রশিক্ষণার্থীর দাপ্তরিক মেধাতালিকা (PDF/Excel)।`}
          actionLabel="নির্বাচিত PDF / প্রিন্ট"
          icon="print"
          disabled={selectedResults.length === 0}
          onClick={() => setPrintMode('selected')}
        />
        <ReportCard
          title="প্রশ্নব্যাংক ব্যাকআপ (Excel)"
          desc={`মোট ${toBnDigits(questions.length)}টি প্রশ্ন, অপশন ও সঠিক উত্তরসহ সংরক্ষিত এক্সেল কপি।`}
          actionLabel="প্রশ্নব্যাংক এক্সপোর্ট"
          disabled={questions.length === 0}
          onClick={() => void exportQuestionsToExcel(questions)}
        />
        <ReportCard
          title="প্রশ্ন ইমপোর্ট নমুনা টেমপ্লেট"
          desc="নতুন প্রশ্ন তৈরির জন্য সকল ৬ ধরনের প্রশ্নের উদাহরণসহ এক্সেল টেমপ্লেট।"
          actionLabel="টেমপ্লেট ডাউনলোড"
          onClick={() => void downloadSampleQuestionTemplate()}
        />
      </div>

      {/* Immutable Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0F294A]" />
          <h2 className="text-base font-bold text-slate-900">
            প্রশাসনিক অডিট লগ (অপরিবর্তনীয় রেকর্ড)
          </h2>
        </div>
        {loadingAudit ? (
          <p className="p-8 text-center text-sm text-slate-500">অডিট লগ লোড হচ্ছে...</p>
        ) : auditLogs.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            এখনো কোনো প্রশাসনিক কার্যক্রম রেকর্ড হয়নি।
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 text-left">সময়</th>
                  <th className="py-2.5 px-4 text-left">অ্যাকশন</th>
                  <th className="py-2.5 px-4 text-left">অ্যাডমিন</th>
                  <th className="py-2.5 px-4 text-left">লক্ষ্য (Target)</th>
                  <th className="py-2.5 px-4 text-left">কারণ / বিবরণ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {formatTimestampBn(log.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#0F294A]">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.actorEmail}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{log.targetId}</td>
                    <td className="py-2.5 px-4 text-slate-800">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {printMode && (
        <PrintableMeritSheet
          results={printMode === 'selected' ? selectedResults : liveResults}
          settings={settings}
          title={
            printMode === 'selected'
              ? 'চূড়ান্তভাবে নির্বাচিত প্রশিক্ষণার্থীদের তালিকা'
              : 'চূড়ান্ত ফলাফল ও মেধাতালিকা'
          }
          onClose={() => setPrintMode(null)}
        />
      )}
    </div>
  );
}

function ReportCard({
  title,
  desc,
  actionLabel,
  icon = 'download',
  disabled = false,
  onClick,
}: {
  title: string;
  desc: string;
  actionLabel: string;
  icon?: 'download' | 'print';
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        </div>
        <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{desc}</p>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-200 rounded-lg hover:bg-[#E7EEF6] disabled:opacity-40 transition-colors"
      >
        {icon === 'print' ? <Printer className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        {actionLabel}
      </button>
    </div>
  );
}
