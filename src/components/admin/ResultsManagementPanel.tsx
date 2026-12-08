import React, { useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  EyeOff,
  FileText,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import { evaluateAttempt } from '../../lib/evaluation';
import { exportResultsToCsv, exportResultsToExcel } from '../../lib/excel';
import { formatDurationSec, toBnDigits } from '../../lib/utils';
import {
  QUALIFICATION_OPTIONS,
  QUESTION_TYPE_LABELS,
  SELECTION_STATUS_LABELS,
  type AnswerDoc,
  type Applicant,
  type Exam,
  type ExamAttempt,
  type Question,
  type QuestionKey,
  type QuestionWithKey,
  type ResultDoc,
  type SelectionStatus,
} from '../../types';
import { PrintableMeritSheet, PrintableResultCard } from '../PrintableResultCard';

interface ResultsManagementPanelProps {
  results: ResultDoc[];
  attempts: ExamAttempt[];
  applicants: Applicant[];
  exams: Exam[];
  questions: QuestionWithKey[];
  onRefresh: () => Promise<void>;
}

export function ResultsManagementPanel({
  results,
  attempts,
  applicants,
  exams,
  questions,
  onRefresh,
}: ResultsManagementPanelProps) {
  const { user, settings, refreshSettings, notify } = useApp();

  const [search, setSearch] = useState('');
  const [examFilter, setExamFilter] = useState('all');
  const [passFilter, setPassFilter] = useState('all');
  const [eduFilter, setEduFilter] = useState('all');
  const [selFilter, setSelFilter] = useState('all');

  const [cutoffMarks, setCutoffMarks] = useState<string>('');
  const [topN, setTopN] = useState<string>('30');
  const [busy, setBusy] = useState(false);

  const [printMeritOpen, setPrintMeritOpen] = useState(false);
  const [cardTarget, setCardTarget] = useState<{
    result: ResultDoc;
    answers: AnswerDoc[];
  } | null>(null);
  const [gradingTarget, setGradingTarget] = useState<{
    result: ResultDoc;
    answers: AnswerDoc[];
  } | null>(null);

  const liveResults = useMemo(
    () =>
      results
        .filter((r) => !r.isTestMode)
        .sort((a, b) => {
          if (b.obtainedMarks !== a.obtainedMarks) return b.obtainedMarks - a.obtainedMarks;
          if (a.violationCount !== b.violationCount) return a.violationCount - b.violationCount;
          return a.durationSec - b.durationSec;
        }),
    [results]
  );

  const pendingEvalAttempts = useMemo(
    () =>
      attempts.filter(
        (a) =>
          !a.isTestMode &&
          !a.evaluated &&
          (a.status === 'submitted' ||
            a.status === 'auto_submitted' ||
            a.status === 'disqualified')
      ),
    [attempts]
  );

  const applicantsMap = useMemo(() => {
    const m = new Map<string, Applicant>();
    applicants.forEach((a) => m.set(a.applicantId, a));
    return m;
  }, [applicants]);

  const examsMap = useMemo(() => {
    const m = new Map<string, Exam>();
    exams.forEach((e) => m.set(e.id, e));
    return m;
  }, [exams]);

  const questionsMap = useMemo(() => {
    const m = new Map<string, Question>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const keysMap = useMemo(() => {
    const m = new Map<string, QuestionKey>();
    questions.forEach((q) =>
      m.set(q.id, {
        questionId: q.id,
        correctAnswer: q.correctAnswer,
        expectedAnswer: q.expectedAnswer,
        updatedBy: q.createdBy,
      })
    );
    return m;
  }, [questions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return liveResults.filter((r) => {
      if (examFilter !== 'all' && r.examId !== examFilter) return false;
      if (passFilter === 'passed' && !r.passed) return false;
      if (passFilter === 'failed' && r.passed) return false;
      if (passFilter === 'manual' && !r.manualReviewPending) return false;
      if (eduFilter !== 'all') {
        const app = applicantsMap.get(r.applicantId);
        const match =
          r.latestEducation === eduFilter ||
          (r.educationSummary || '').includes(eduFilter) ||
          (app?.qualifications || []).includes(eduFilter);
        if (!match) return false;
      }
      if (selFilter !== 'all' && r.selectionStatus !== selFilter) return false;
      if (q) {
        const hay = `${r.applicantName} ${r.normalizedMobile} ${r.applicantId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [liveResults, search, examFilter, passFilter, eduFilter, selFilter, applicantsMap]);

  const handleEvaluatePending = async () => {
    if (!user || pendingEvalAttempts.length === 0) return;
    setBusy(true);
    try {
      const actor = user.email || user.uid;
      for (const att of pendingEvalAttempts) {
        await evaluateAttempt({
          attempt: att,
          exam: examsMap.get(att.examId),
          questionsMap,
          keysMap,
          applicant: applicantsMap.get(att.applicantId),
          evaluatorEmail: actor,
        });
      }
      await recordAuditLog({
        action: 'AUTO_EVALUATE_ATTEMPTS',
        targetType: 'results',
        targetId: `${pendingEvalAttempts.length}_attempts`,
        reason: `${pendingEvalAttempts.length}টি জমাকৃত পরীক্ষা স্বয়ংক্রিয়ভাবে মূল্যায়ন করা হয়েছে`,
      });
      notify(
        `${toBnDigits(pendingEvalAttempts.length)}টি পরীক্ষা সফলভাবে মূল্যায়ন হয়েছে!`,
        'success'
      );
      await onRefresh();
    } catch (err) {
      console.error(err);
      notify('মূল্যায়নের সময় ত্রুটি হয়েছে।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCutoff = async () => {
    const cutoff = Number(cutoffMarks);
    if (!Number.isFinite(cutoff) || cutoff < 0) {
      notify('সঠিক কাট-অফ নম্বর লিখুন।', 'warning');
      return;
    }
    setBusy(true);
    try {
      const batch = writeBatch(db);
      let count = 0;
      filtered.forEach((r) => {
        const nextSel: SelectionStatus =
          r.obtainedMarks >= cutoff && r.passed ? 'selected' : 'not_selected';
        if (nextSel === 'selected') count += 1;
        batch.update(doc(db, 'results', r.attemptId), {
          selectionStatus: nextSel,
          updatedAt: serverTimestamp(),
        });
        const app = applicantsMap.get(r.applicantId);
        if (app && nextSel === 'selected') {
          batch.update(doc(db, 'applicants', r.applicantId), {
            status: 'selected',
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
      await recordAuditLog({
        action: 'APPLY_CUTOFF_SELECTION',
        targetType: 'results',
        targetId: `cutoff_${cutoff}`,
        reason: `কাট-অফ নম্বর ${cutoff} অনুযায়ী ${count} জন নির্বাচিত`,
      });
      notify(`কাট-অফ অনুযায়ী ${toBnDigits(count)} জন প্রার্থী নির্বাচিত হয়েছেন।`, 'success');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'results');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectTopN = async () => {
    const n = Math.max(1, Math.round(Number(topN) || 0));
    if (!n) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      let picked = 0;
      filtered.forEach((r) => {
        const qualify = r.passed && picked < n;
        if (qualify) picked += 1;
        const nextSel: SelectionStatus = qualify ? 'selected' : r.passed ? 'waiting' : 'not_selected';
        batch.update(doc(db, 'results', r.attemptId), {
          selectionStatus: nextSel,
          updatedAt: serverTimestamp(),
        });
        if (qualify && applicantsMap.has(r.applicantId)) {
          batch.update(doc(db, 'applicants', r.applicantId), {
            status: 'selected',
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
      await recordAuditLog({
        action: 'SELECT_TOP_CANDIDATES',
        targetType: 'results',
        targetId: `top_${n}`,
        reason: `মেধাক্রম অনুযায়ী শীর্ষ ${picked} জন প্রার্থী নির্বাচিত`,
      });
      notify(`মেধাক্রম অনুযায়ী শীর্ষ ${toBnDigits(picked)} জন নির্বাচিত হয়েছেন।`, 'success');
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'results');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishToggle = async (publish: boolean) => {
    if (!user) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      filtered.forEach((r) => {
        batch.update(doc(db, 'results', r.attemptId), {
          isPublished: publish,
          updatedAt: serverTimestamp(),
        });
      });
      batch.set(
        doc(db, 'systemSettings', 'main'),
        {
          ...settings,
          resultsPublished: publish,
          updatedAt: serverTimestamp(),
          updatedBy: user.email || user.uid,
        },
        { merge: false }
      );
      await batch.commit();
      await recordAuditLog({
        action: publish ? 'PUBLISH_RESULTS' : 'HIDE_RESULTS',
        targetType: 'results',
        targetId: `${filtered.length}_results`,
        reason: publish ? 'ফলাফল শিক্ষার্থীদের জন্য প্রকাশ করা হয়েছে' : 'ফলাফল গোপন করা হয়েছে',
      });
      await refreshSettings();
      await onRefresh();
      notify(publish ? 'ফলাফল সফলভাবে প্রকাশিত হয়েছে!' : 'ফলাফল গোপন করা হয়েছে।', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'results');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectionChange = async (r: ResultDoc, nextSel: SelectionStatus) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'results', r.attemptId), {
        selectionStatus: nextSel,
        updatedAt: serverTimestamp(),
      });
      if (applicantsMap.has(r.applicantId) && nextSel === 'selected') {
        batch.update(doc(db, 'applicants', r.applicantId), {
          status: 'selected',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `results/${r.attemptId}`);
    }
  };

  const loadAnswersFor = async (r: ResultDoc): Promise<AnswerDoc[]> => {
    const snap = await getDocs(
      query(collection(db, 'answers'), where('attemptId', '==', r.attemptId), limit(200))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnswerDoc, 'id'>) }));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F294A]">ফলাফল ও মূল্যায়ন ব্যবস্থাপনা</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            মোট মূল্যায়িত: {toBnDigits(liveResults.length)} জন · প্রকাশ অবস্থা:{' '}
            <strong className={settings.resultsPublished ? 'text-[#15803D]' : 'text-slate-700'}>
              {settings.resultsPublished ? 'প্রকাশিত' : 'অপ্রকাশিত'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingEvalAttempts.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEvaluatePending()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              অপেক্ষমাণ মূল্যায়ন সম্পন্ন ({toBnDigits(pendingEvalAttempts.length)})
            </button>
          )}
          <button
            type="button"
            disabled={busy || filtered.length === 0}
            onClick={() => void handlePublishToggle(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-lg hover:bg-[#E7EEF6] disabled:opacity-50"
          >
            <Eye className="w-3.5 h-3.5" />
            ফলাফল প্রকাশ
          </button>
          <button
            type="button"
            disabled={busy || filtered.length === 0}
            onClick={() => void handlePublishToggle(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <EyeOff className="w-3.5 h-3.5" />
            গোপন করুন
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void exportResultsToExcel(filtered, applicantsMap)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportResultsToCsv(filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => setPrintMeritOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF / প্রিন্ট শিট
          </button>
        </div>
      </div>

      {/* Pending auto-evaluation banner */}
      {pendingEvalAttempts.length > 0 && (
        <div className="p-4 bg-[#ECFDF3] border border-[#BBF7D0] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#14532D]">
          <span>
            <strong>{toBnDigits(pendingEvalAttempts.length)}টি</strong> জমাকৃত পরীক্ষা স্বয়ংক্রিয়
            মূল্যায়নের অপেক্ষায় আছে (নিরাপত্তার কারণে উত্তরপত্র কেবল অ্যাডমিন সেশন বা Cloud
            Function-এ মূল্যায়িত হয়)।
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEvaluatePending()}
            className="px-4 py-1.5 text-xs font-semibold bg-[#15803D] text-white rounded-lg hover:bg-[#166534] whitespace-nowrap shrink-0"
          >
            এখনই মূল্যায়ন করুন
          </button>
        </div>
      )}

      {/* Filters & Selection Automation */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, মোবাইল বা আইডি..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">সকল পরীক্ষা</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>
          <select
            value={passFilter}
            onChange={(e) => setPassFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">পাস / ফেল (সব)</option>
            <option value="passed">শুধু উত্তীর্ণ</option>
            <option value="failed">শুধু অনুত্তীর্ণ</option>
            <option value="manual">লিখিত মূল্যায়ন বাকি</option>
          </select>
          <select
            value={eduFilter}
            onChange={(e) => setEduFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">সকল যোগ্যতা</option>
            {QUALIFICATION_OPTIONS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
          <select
            value={selFilter}
            onChange={(e) => setSelFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            <option value="all">নির্বাচন অবস্থা (সব)</option>
            {(Object.keys(SELECTION_STATUS_LABELS) as SelectionStatus[]).map((s) => (
              <option key={s} value={s}>
                {SELECTION_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>

        {/* Cutoff & Top-N toolbar */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#0F294A]" />
            <span className="font-semibold text-slate-700">কাট-অফ নম্বর:</span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={cutoffMarks}
              onChange={(e) => setCutoffMarks(e.target.value)}
              placeholder="যেমন: 15"
              className="w-20 border border-slate-300 rounded px-2 py-1 font-mono"
            />
            <button
              type="button"
              disabled={busy || !cutoffMarks || filtered.length === 0}
              onClick={() => void handleApplyCutoff()}
              className="px-3 py-1 bg-[#F2F6FA] border border-slate-300 rounded font-semibold text-[#0F294A] hover:bg-[#E7EEF6] disabled:opacity-50"
            >
              প্রয়োগ করুন
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">শীর্ষ প্রার্থী নির্বাচন:</span>
            <input
              type="number"
              min={1}
              max={500}
              value={topN}
              onChange={(e) => setTopN(e.target.value)}
              className="w-16 border border-slate-300 rounded px-2 py-1 font-mono"
            />
            <button
              type="button"
              disabled={busy || filtered.length === 0}
              onClick={() => void handleSelectTopN()}
              className="px-3 py-1 bg-[#F2F6FA] border border-slate-300 rounded font-semibold text-[#0F294A] hover:bg-[#E7EEF6] disabled:opacity-50"
            >
              শীর্ষ {toBnDigits(topN || 0)} জন নির্বাচন
            </button>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            কোনো মূল্যায়িত ফলাফল পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-2.5 text-center w-12">ক্রম</th>
                  <th className="py-3 px-2.5 text-left">পরীক্ষার্থী</th>
                  <th className="py-3 px-2.5 text-left">যোগ্যতা</th>
                  <th className="py-3 px-2.5 text-center">সঠিক/ভুল/বাকি</th>
                  <th className="py-3 px-2.5 text-right">লিখিত</th>
                  <th className="py-3 px-2.5 text-right">টাইপিং</th>
                  <th className="py-3 px-2.5 text-right">প্রাপ্ত / মোট</th>
                  <th className="py-3 px-2.5 text-right">%</th>
                  <th className="py-3 px-2.5 text-center">ফলাফল</th>
                  <th className="py-3 px-2.5 text-center">সময় / ভঙ্গ</th>
                  <th className="py-3 px-2.5 text-center">নির্বাচন</th>
                  <th className="py-3 px-2.5 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((r, idx) => (
                  <tr key={r.attemptId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-2.5 text-center font-mono font-bold tabular-nums text-[#0F294A]">
                      {toBnDigits(idx + 1)}
                    </td>
                    <td className="py-2.5 px-2.5">
                      <p className="font-semibold text-slate-900 text-sm">{r.applicantName}</p>
                      <p className="font-mono tabular-nums text-slate-500">
                        {r.applicantId} · {toBnDigits(r.normalizedMobile)}
                      </p>
                      {r.manualReviewPending && (
                        <p className="text-[11px] font-semibold text-[#B45309]">
                          লিখিত মূল্যায়ন বাকি
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-600">{r.latestEducation || '—'}</td>
                    <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                      <span className="text-[#15803D]">{toBnDigits(r.correctAnswers)}</span> /{' '}
                      <span className="text-[#B91C1C]">{toBnDigits(r.incorrectAnswers)}</span> /{' '}
                      <span className="text-slate-400">{toBnDigits(r.unansweredQuestions)}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {toBnDigits(r.writtenMarks)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {toBnDigits(r.typingMarks)}
                      {(r.typingWpm ?? 0) > 0 && (
                        <span className="block text-[10px] text-slate-500">
                          {toBnDigits(r.typingWpm)} WPM
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                      {toBnDigits(r.obtainedMarks)} / {toBnDigits(r.totalMarks)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {toBnDigits(r.percentage)}%
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-center font-semibold ${
                        r.passed ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {r.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-slate-600">
                      {formatDurationSec(r.durationSec)} ·{' '}
                      <span className={r.violationCount > 0 ? 'text-[#B91C1C] font-bold' : ''}>
                        {toBnDigits(r.violationCount)}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-center">
                      <select
                        value={r.selectionStatus}
                        onChange={(e) =>
                          void handleSelectionChange(r, e.target.value as SelectionStatus)
                        }
                        className="border border-slate-300 rounded px-1.5 py-1 bg-white text-[11px]"
                      >
                        {(Object.keys(SELECTION_STATUS_LABELS) as SelectionStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {SELECTION_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            const ans = await loadAnswersFor(r);
                            setGradingTarget({ result: r, answers: ans });
                          }}
                          className="p-1.5 text-[#0F294A] hover:bg-slate-100 rounded"
                          title="লিখিত উত্তর মূল্যায়ন / নম্বর সংশোধন"
                        >
                          <ClipboardCheck className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ans = await loadAnswersFor(r);
                            setCardTarget({ result: r, answers: ans });
                          }}
                          className="p-1.5 text-slate-500 hover:text-[#0F294A] rounded"
                          title="একক ফলাফল কার্ড / PDF"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {printMeritOpen && (
        <PrintableMeritSheet
          results={filtered}
          settings={settings}
          onClose={() => setPrintMeritOpen(false)}
        />
      )}

      {cardTarget && (
        <PrintableResultCard
          result={cardTarget.result}
          applicant={applicantsMap.get(cardTarget.result.applicantId)}
          settings={settings}
          answers={cardTarget.answers}
          questionsMap={questionsMap}
          keysMap={keysMap}
          showAnswerKeys
          onClose={() => setCardTarget(null)}
        />
      )}

      {gradingTarget && (
        <ManualGradingModal
          result={gradingTarget.result}
          answers={gradingTarget.answers}
          questionsMap={questionsMap}
          keysMap={keysMap}
          onSaved={async () => {
            setGradingTarget(null);
            await onRefresh();
          }}
          onClose={() => setGradingTarget(null)}
        />
      )}
    </div>
  );
}

function ManualGradingModal({
  result,
  answers,
  questionsMap,
  keysMap,
  onSaved,
  onClose,
}: {
  result: ResultDoc;
  answers: AnswerDoc[];
  questionsMap: Map<string, Question>;
  keysMap: Map<string, QuestionKey>;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { user, notify } = useApp();
  const [marksDraft, setMarksDraft] = useState<Record<string, string>>(() => {
    const obj: Record<string, string> = {};
    answers.forEach((a) => {
      obj[a.id] =
        a.awardedMarks !== null && a.awardedMarks !== undefined ? String(a.awardedMarks) : '';
    });
    return obj;
  });
  const [commentsDraft, setCommentsDraft] = useState<Record<string, string>>(() => {
    const obj: Record<string, string> = {};
    answers.forEach((a) => {
      obj[a.id] = a.evaluatorComment || '';
    });
    return obj;
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const actor = user.email || user.uid;
      const batch = writeBatch(db);

      let objectiveMarks = 0;
      let writtenMarks = 0;
      let typingMarks = 0;
      let negativeDeduction = 0;
      let correctAnswers = 0;
      let incorrectAnswers = 0;
      let manualPending = false;

      for (const a of answers) {
        const q = questionsMap.get(a.questionId);
        const maxM = q?.marks ?? 100;
        const rawStr = (marksDraft[a.id] ?? '').trim();
        const hasVal = rawStr !== '';
        const num = hasVal ? Math.max(-10, Math.min(maxM, Number(rawStr))) : null;
        const comment = (commentsDraft[a.id] || '').slice(0, 500);

        const responded = Boolean(a.selectedOption || a.responseText);

        if (num !== null && Number.isFinite(num)) {
          const ok = num > 0 && num >= maxM * 0.5;
          batch.update(doc(db, 'answers', a.id), {
            awardedMarks: num,
            isCorrect: ok,
            evaluatorComment: comment,
            evaluatedBy: actor,
          });
          if (a.questionType === 'short_answer') {
            writtenMarks += Math.max(0, num);
          } else if (
            a.questionType === 'english_typing' ||
            a.questionType === 'bangla_typing'
          ) {
            typingMarks += Math.max(0, num);
          } else {
            if (num >= 0) objectiveMarks += num;
            else negativeDeduction += Math.abs(num);
          }
          if (responded) {
            if (ok) correctAnswers += 1;
            else incorrectAnswers += 1;
          }
        } else if (a.questionType === 'short_answer' && responded) {
          manualPending = true;
        }
      }

      const obtainedMarks = Math.max(
        0,
        Math.round((objectiveMarks + writtenMarks + typingMarks - negativeDeduction) * 100) / 100
      );
      const percentage =
        result.totalMarks > 0
          ? Math.min(100, Math.round((obtainedMarks / result.totalMarks) * 10000) / 100)
          : 0;
      const passed = obtainedMarks >= result.passMarks;

      batch.update(doc(db, 'results', result.attemptId), {
        objectiveMarks: Math.round(objectiveMarks * 100) / 100,
        writtenMarks: Math.round(writtenMarks * 100) / 100,
        typingMarks: Math.round(typingMarks * 100) / 100,
        negativeDeduction: Math.round(negativeDeduction * 100) / 100,
        correctAnswers,
        incorrectAnswers,
        obtainedMarks,
        percentage,
        passed,
        manualReviewPending: manualPending,
        evaluatedBy: actor,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await recordAuditLog({
        action: 'MANUAL_GRADE_UPDATE',
        targetType: 'result',
        targetId: result.attemptId,
        reason: `ম্যানুয়াল নম্বর সমন্বয়: মোট প্রাপ্ত নম্বর ${obtainedMarks}/${result.totalMarks}`,
      });
      notify('নম্বর ও মন্তব্য সফলভাবে সংরক্ষিত হয়েছে।', 'success');
      await onSaved();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `results/${result.attemptId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/60 overflow-y-auto p-4 flex items-start justify-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full my-6 overflow-hidden shadow-2xl">
        <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">
              উত্তরপত্র মূল্যায়ন ও নম্বর সংশোধন — {result.applicantName}
            </h2>
            <p className="text-xs text-slate-200 font-mono tabular-nums">
              {result.applicantId} · {result.examTitle}
            </p>
          </div>
          <button type="button" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
          {answers.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">কোনো উত্তর পাওয়া যায়নি।</p>
          ) : (
            answers.map((a, idx) => {
              const q = questionsMap.get(a.questionId);
              const key = keysMap.get(a.questionId);
              return (
                <div
                  key={a.id}
                  className={`p-4 rounded-xl border text-sm space-y-2.5 ${
                    a.questionType === 'short_answer'
                      ? 'border-[#0F294A]/40 bg-[#F8FAFC]'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold text-slate-900">
                      {toBnDigits(idx + 1)}. {q?.questionText || a.questionId}
                    </p>
                    <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                      সর্বোচ্চ: {toBnDigits(q?.marks ?? 0)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{QUESTION_TYPE_LABELS[a.questionType]}</p>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg text-xs space-y-1">
                    <p>
                      <strong className="text-slate-600">পরীক্ষার্থীর উত্তর:</strong>{' '}
                      <span className="text-slate-900 whitespace-pre-line">
                        {a.selectedOption || a.responseText || 'উত্তর দেওয়া হয়নি'}
                      </span>
                    </p>
                    {key && (key.correctAnswer || key.expectedAnswer) && (
                      <p>
                        <strong className="text-[#15803D]">সঠিক / প্রত্যাশিত উত্তর:</strong>{' '}
                        {key.correctAnswer || key.expectedAnswer}
                      </p>
                    )}
                    {a.typingStats && (
                      <p className="font-mono tabular-nums text-slate-600">
                        WPM: {toBnDigits(a.typingStats.wpm)} · নির্ভুলতা:{' '}
                        {toBnDigits(a.typingStats.accuracy)}% · সঠিক:{' '}
                        {toBnDigits(a.typingStats.correctChars)} · ভুল:{' '}
                        {toBnDigits(a.typingStats.incorrectChars)}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        প্রদত্ত নম্বর (আংশিক অনুমোদিত)
                      </label>
                      <input
                        type="number"
                        step={0.25}
                        min={-10}
                        max={q?.marks ?? 100}
                        value={marksDraft[a.id] ?? ''}
                        onChange={(e) =>
                          setMarksDraft((p) => ({ ...p, [a.id]: e.target.value }))
                        }
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        মূল্যায়নকারীর মন্তব্য (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        maxLength={500}
                        value={commentsDraft[a.id] ?? ''}
                        onChange={(e) =>
                          setCommentsDraft((p) => ({ ...p, [a.id]: e.target.value }))
                        }
                        placeholder="সংক্ষিপ্ত মন্তব্য লিখুন..."
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'সংরক্ষণ হচ্ছে...' : 'নম্বর ও ফলাফল হালনাগাদ করুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
