import React, { useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { FileText, FlaskConical, Play, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useApp } from '../../context/AppContext';
import { formatDurationSec, formatTimestampBn, toBnDigits } from '../../lib/utils';
import type {
  AnswerDoc,
  Applicant,
  Exam,
  ExamAttempt,
  Question,
  QuestionKey,
  QuestionWithKey,
  ResultDoc,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { PrintableResultCard } from '../PrintableResultCard';

interface TestExamPanelProps {
  exams: Exam[];
  attempts: ExamAttempt[];
  results: ResultDoc[];
  questions: QuestionWithKey[];
  onLaunchTest: (exam: Exam, mockApplicant: Applicant) => void;
  onRefresh: () => Promise<void>;
}

export function TestExamPanel({
  exams,
  attempts,
  results,
  questions,
  onLaunchTest,
  onRefresh,
}: TestExamPanelProps) {
  const { user, settings, notify } = useApp();
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewResult, setViewResult] = useState<{
    result: ResultDoc;
    answers: AnswerDoc[];
  } | null>(null);

  const testAttempts = useMemo(
    () => attempts.filter((a) => a.isTestMode),
    [attempts]
  );
  const testResults = useMemo(
    () => results.filter((r) => r.isTestMode),
    [results]
  );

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

  const makeAdminTestApplicant = (): Applicant => ({
    applicantId: 'TEST-ADMIN-001',
    ownerUid: user?.uid || 'admin',
    fullName: `${user?.displayName || 'অ্যাডমিন'} (TEST MODE)`,
    fatherName: 'পরীক্ষামূলক',
    motherName: 'পরীক্ষামূলক',
    dateOfBirth: '1995-01-01',
    gender: 'পুরুষ',
    mobile: '01700000000',
    normalizedMobile: '01700000000',
    presentAddress: settings.location,
    permanentAddress: settings.location,
    upazila: 'আখাউড়া',
    district: 'ব্রাহ্মণবাড়িয়া',
    qualifications: ['Honours / স্নাতক'],
    latestEducation: 'Honours / স্নাতক',
    institutionName: settings.officeName,
    passingYear: '2020',
    deviceOwnership: 'Laptop আছে',
    regularComputerUse: 'হ্যাঁ',
    computerExperience: 'অত্যন্ত ভালো',
    banglaTyping: 'হ্যাঁ',
    englishTyping: 'হ্যাঁ',
    englishTypingSpeed: '৪০ WPM-এর বেশি',
    skills: {
      msWord: 'হ্যাঁ',
      msExcel: 'হ্যাঁ',
      sendEmail: 'হ্যাঁ',
      internetBrowsing: 'হ্যাঁ',
      googleDrive: 'হ্যাঁ',
      priorOnlineTraining: 'হ্যাঁ',
      priorFreelancing: 'হ্যাঁ',
      knowMarketplaces: 'হ্যাঁ',
      knowFreelancingFields: 'হ্যাঁ',
    },
    commitment: {
      full30Days: 'হ্যাঁ',
      punctualDaily: 'হ্যাঁ',
      regularPractice: 'হ্যাঁ',
      fourToSixHours: 'হ্যাঁ',
      regularClassPledge: 'হ্যাঁ',
      useOwnComputer: 'হ্যাঁ',
      continueFreelancing: 'হ্যাঁ',
    },
    declarationAccepted: true,
    status: 'approved',
  });

  const handleClearAllTestAttempts = async () => {
    setBusy(true);
    try {
      const [ansSnap, logSnap] = await Promise.all([
        getDocs(query(collection(db, 'answers'), where('isTestMode', '==', true), limit(400))),
        getDocs(query(collection(db, 'violationLogs'), where('isTestMode', '==', true), limit(400))),
      ]);

      const refs = [
        ...testAttempts.map((a) => doc(db, 'examAttempts', a.attemptId)),
        ...testResults.map((r) => doc(db, 'results', r.attemptId)),
        ...ansSnap.docs.map((d) => d.ref),
        ...logSnap.docs.map((d) => d.ref),
      ];

      for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      notify('সকল টেস্ট পরীক্ষার রেকর্ড নিরাপদে রিসেট করা হয়েছে।', 'success');
      setConfirmClear(false);
      await onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'examAttempts');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <FlaskConical className="w-6 h-6 text-amber-800 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-lg font-bold text-amber-950">
              টেস্ট এক্সাম মোড (TEST EXAMINATION MODE)
            </h1>
            <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
              এখানে আপনি নিজেই সম্পূর্ণ পরীক্ষা দিয়ে প্রতিটি প্রশ্নের আলাদা টাইমার, স্বয়ংক্রিয় প্রশ্ন
              পরিবর্তন, উত্তর সংরক্ষণ, ফুলস্ক্রিন, ট্যাব সুইচ শনাক্তকরণ, টাইপিং গতি এবং স্বয়ংক্রিয়
              মূল্যায়ন যাচাই করতে পারবেন। <strong>এটি প্রকৃত পরীক্ষার্থীদের ফলাফলে কোনো প্রভাব ফেলবে না।</strong>
            </p>
          </div>
        </div>

        {(testAttempts.length > 0 || testResults.length > 0) && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#991B1B] bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            সকল টেস্ট প্রচেষ্টা রিসেট করুন
          </button>
        )}
      </div>

      {/* Available Exams to Test */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-bold text-[#0F294A] mb-3">
          পরীক্ষামূলকভাবে অংশগ্রহণের জন্য পরীক্ষা নির্বাচন করুন
        </h2>
        {exams.length === 0 ? (
          <p className="text-sm text-slate-500">
            আগে &ldquo;পরীক্ষা সেটিংস&rdquo; থেকে কমপক্ষে একটি পরীক্ষা তৈরি করুন।
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {exams.map((ex) => (
              <div
                key={ex.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <h3 className="font-bold text-slate-900">
                    {ex.title}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      ({ex.isActive ? 'সক্রিয়' : 'ড্রাফট / নিষ্ক্রিয়'})
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    প্রশ্ন: {toBnDigits(ex.totalQuestions)} টি · মোট নম্বর:{' '}
                    {toBnDigits(ex.totalMarks)} · পাস নম্বর: {toBnDigits(ex.passMarks)} · সময়:{' '}
                    {toBnDigits(ex.totalDurationMin)} মি.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={ex.totalQuestions === 0}
                  onClick={() => onLaunchTest(ex, makeAdminTestApplicant())}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  TEST MODE-এ পরীক্ষা দিন
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Past Test Results */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            পূর্ববর্তী টেস্ট পরীক্ষার ফলাফল ({toBnDigits(testResults.length)})
          </h2>
        </div>
        {testResults.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            এখনো কোনো টেস্ট পরীক্ষা সম্পন্ন হয়নি।
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 text-left">পরীক্ষা</th>
                  <th className="py-2.5 px-4 text-left">তারিখ ও সময়</th>
                  <th className="py-2.5 px-4 text-center">সঠিক/ভুল</th>
                  <th className="py-2.5 px-4 text-right">প্রাপ্ত নম্বর</th>
                  <th className="py-2.5 px-4 text-right">%</th>
                  <th className="py-2.5 px-4 text-center">সময়</th>
                  <th className="py-2.5 px-4 text-center">নিয়ম ভঙ্গ</th>
                  <th className="py-2.5 px-4 text-right">বিস্তারিত</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {testResults.map((r) => (
                  <tr key={r.attemptId}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{r.examTitle}</td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {formatTimestampBn(r.evaluatedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-center font-mono tabular-nums">
                      {toBnDigits(r.correctAnswers)} / {toBnDigits(r.incorrectAnswers)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums">
                      {toBnDigits(r.obtainedMarks)} / {toBnDigits(r.totalMarks)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {toBnDigits(r.percentage)}%
                    </td>
                    <td className="py-2.5 px-4 text-center font-mono tabular-nums">
                      {formatDurationSec(r.durationSec)}
                    </td>
                    <td className="py-2.5 px-4 text-center font-mono tabular-nums">
                      {toBnDigits(r.violationCount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          const snap = await getDocs(
                            query(
                              collection(db, 'answers'),
                              where('attemptId', '==', r.attemptId),
                              limit(200)
                            )
                          );
                          setViewResult({
                            result: r,
                            answers: snap.docs.map((d) => ({
                              id: d.id,
                              ...(d.data() as Omit<AnswerDoc, 'id'>),
                            })),
                          });
                        }}
                        className="inline-flex items-center gap-1 text-[#0F294A] font-semibold hover:underline"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        রিপোর্ট
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewResult && (
        <PrintableResultCard
          result={viewResult.result}
          settings={settings}
          answers={viewResult.answers}
          questionsMap={questionsMap}
          keysMap={keysMap}
          showAnswerKeys
          onClose={() => setViewResult(null)}
        />
      )}

      <ConfirmDialog
        open={confirmClear}
        title="সকল টেস্ট প্রচেষ্টা মুছে ফেলুন"
        description="শুধুমাত্র TEST MODE-এর প্রচেষ্টা, উত্তর, লগ এবং টেস্ট ফলাফল মুছে ফেলা হবে। প্রকৃত আবেদনকারীদের কোনো তথ্য পরিবর্তিত হবে না।"
        confirmLabel="সব টেস্ট ডাটা মুছুন"
        variant="danger"
        busy={busy}
        onConfirm={handleClearAllTestAttempts}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
