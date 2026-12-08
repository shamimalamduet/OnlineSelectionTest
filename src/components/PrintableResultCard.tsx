import React from 'react';
import { Printer, X, CheckCircle2, XCircle, MinusCircle } from 'lucide-react';
import {
  EMBLEM_IMAGE_PATH,
  QUESTION_TYPE_LABELS,
  SELECTION_STATUS_LABELS,
  type AnswerDoc,
  type Applicant,
  type Question,
  type QuestionKey,
  type ResultDoc,
  type SystemSettings,
} from '../types';
import {
  formatDurationBn,
  formatDurationSec,
  formatTimestampBn,
  isSafeImageSrc,
  toBnDigits,
} from '../lib/utils';

interface PrintableResultCardProps {
  result: ResultDoc;
  applicant?: Applicant;
  settings: SystemSettings;
  answers?: AnswerDoc[];
  questionsMap?: Map<string, Question>;
  keysMap?: Map<string, QuestionKey>;
  showAnswerKeys?: boolean;
  onClose?: () => void;
  embedded?: boolean;
}

export function PrintableResultCard({
  result,
  applicant,
  settings,
  answers,
  questionsMap,
  keysMap,
  showAnswerKeys = false,
  onClose,
  embedded = false,
}: PrintableResultCardProps) {
  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;

  const body = (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-4xl mx-auto text-slate-900 print:border-0 print:p-0 print:max-w-none">
      <div className="no-print flex items-center justify-between gap-3 pb-4 mb-6 border-b border-slate-200">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {result.isTestMode ? 'টেস্ট পরীক্ষার ফলাফল কার্ড' : 'একক পরীক্ষার্থীর ফলাফল কার্ড'}
          </h2>
          <p className="text-xs text-slate-500">
            প্রিন্ট ডায়ালগ থেকে &ldquo;Save as PDF&rdquo; নির্বাচন করে বাংলা PDF ডাউনলোড করুন।
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66] whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            প্রিন্ট / PDF
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-800 border border-slate-200 rounded-lg"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Header */}
      <div className="flex items-center gap-4 pb-5 border-b-2 border-[#0F294A]">
        <img
          src={logoSrc}
          alt="প্রতীক"
          referrerPolicy="no-referrer"
          className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
        />
        <div className="flex-1">
          <p className="text-xs text-slate-600">{settings.organizationName}</p>
          <h1 className="text-xl font-bold text-[#0F294A]">{settings.officeName}</h1>
          <p className="text-xs text-slate-600">{settings.location}</p>
          <p className="text-sm font-semibold text-slate-900 mt-1">
            {result.examTitle}
            {result.isTestMode ? ' (পরীক্ষামূলক / TEST MODE)' : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs text-slate-500">ফলাফল</p>
          <p
            className={`text-lg font-bold ${
              result.passed ? 'text-[#15803D]' : 'text-[#B91C1C]'
            }`}
          >
            {result.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            {SELECTION_STATUS_LABELS[result.selectionStatus]}
          </p>
        </div>
      </div>

      {/* Candidate Identity */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 px-4 my-5 bg-[#F2F6FA] border border-slate-200 rounded-lg text-sm">
        <div>
          <span className="text-xs text-slate-500 block">পরীক্ষার্থীর নাম</span>
          <span className="font-bold text-slate-900">{result.applicantName}</span>
        </div>
        <div>
          <span className="text-xs text-slate-500 block">আবেদন আইডি</span>
          <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
            {result.applicantId}
          </span>
        </div>
        <div>
          <span className="text-xs text-slate-500 block">মোবাইল নম্বর</span>
          <span className="font-mono tabular-nums text-slate-900">
            {toBnDigits(result.normalizedMobile)}
          </span>
        </div>
        <div>
          <span className="text-xs text-slate-500 block">শিক্ষাগত যোগ্যতা</span>
          <span className="text-slate-900">
            {result.latestEducation || applicant?.latestEducation || '—'}
          </span>
        </div>
      </div>

      {/* Score Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <ScoreBox
          label="প্রাপ্ত নম্বর / মোট নম্বর"
          value={`${toBnDigits(result.obtainedMarks)} / ${toBnDigits(result.totalMarks)}`}
          highlight
        />
        <ScoreBox label="শতকরা নম্বর" value={`${toBnDigits(result.percentage)}%`} />
        <ScoreBox label="পাস নম্বর" value={toBnDigits(result.passMarks)} />
        <ScoreBox label="ব্যয়িত সময়" value={formatDurationBn(result.durationSec)} />
      </div>

      {/* Breakdown Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-lg mb-6">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-3 text-left font-semibold">মোট প্রশ্ন</th>
              <th className="py-2.5 px-3 text-center font-semibold">সঠিক</th>
              <th className="py-2.5 px-3 text-center font-semibold">ভুল</th>
              <th className="py-2.5 px-3 text-center font-semibold">অনুত্তরিত</th>
              <th className="py-2.5 px-3 text-right font-semibold">নৈর্ব্যক্তিক</th>
              <th className="py-2.5 px-3 text-right font-semibold">লিখিত</th>
              <th className="py-2.5 px-3 text-right font-semibold">টাইপিং</th>
              <th className="py-2.5 px-3 text-right font-semibold">নেগেটিভ</th>
              <th className="py-2.5 px-3 text-center font-semibold">নিয়ম ভঙ্গ</th>
            </tr>
          </thead>
          <tbody>
            <tr className="font-mono tabular-nums text-slate-900">
              <td className="py-2.5 px-3">{toBnDigits(result.totalQuestions)}</td>
              <td className="py-2.5 px-3 text-center text-[#15803D] font-semibold">
                {toBnDigits(result.correctAnswers)}
              </td>
              <td className="py-2.5 px-3 text-center text-[#B91C1C]">
                {toBnDigits(result.incorrectAnswers)}
              </td>
              <td className="py-2.5 px-3 text-center text-slate-500">
                {toBnDigits(result.unansweredQuestions)}
              </td>
              <td className="py-2.5 px-3 text-right">{toBnDigits(result.objectiveMarks)}</td>
              <td className="py-2.5 px-3 text-right">{toBnDigits(result.writtenMarks)}</td>
              <td className="py-2.5 px-3 text-right">{toBnDigits(result.typingMarks)}</td>
              <td className="py-2.5 px-3 text-right text-[#B91C1C]">
                -{toBnDigits(result.negativeDeduction)}
              </td>
              <td className="py-2.5 px-3 text-center">{toBnDigits(result.violationCount)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {(result.typingWpm || 0) > 0 || (result.typingAccuracy || 0) > 0 ? (
        <div className="mb-6 py-3 px-4 bg-slate-50 border border-slate-200 rounded-lg text-sm flex flex-wrap gap-6">
          <span>
            গড় টাইপিং গতি:{' '}
            <strong className="font-mono tabular-nums">{toBnDigits(result.typingWpm ?? 0)} WPM</strong>
          </span>
          <span>
            গড় টাইপিং নির্ভুলতা:{' '}
            <strong className="font-mono tabular-nums">
              {toBnDigits(result.typingAccuracy ?? 0)}%
            </strong>
          </span>
        </div>
      ) : null}

      {/* Question-by-question breakdown (Admin or Test Mode) */}
      {answers && questionsMap && answers.length > 0 && (
        <section className="mb-6">
          <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
            প্রশ্নভিত্তিক মূল্যায়ন বিবরণী
          </h3>
          <div className="space-y-2.5">
            {answers.map((ans, idx) => {
              const q = questionsMap.get(ans.questionId);
              const key = keysMap?.get(ans.questionId);
              const responded = Boolean(ans.selectedOption || ans.responseText);
              return (
                <div
                  key={ans.id}
                  className="p-3 border border-slate-200 rounded-lg text-xs print-break-inside-avoid"
                >
                  <div className="flex items-start justify-between gap-3 mb-1.5">
                    <div className="font-semibold text-slate-900">
                      {toBnDigits(idx + 1)}. {q?.questionText || ans.questionId}
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                      {ans.isCorrect === true && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                      )}
                      {ans.isCorrect === false && responded && (
                        <XCircle className="w-3.5 h-3.5 text-[#B91C1C]" />
                      )}
                      {!responded && <MinusCircle className="w-3.5 h-3.5 text-slate-400" />}
                      <span className="font-bold">
                        {ans.awardedMarks !== null && ans.awardedMarks !== undefined
                          ? toBnDigits(ans.awardedMarks)
                          : 'মূল্যায়নাধীন'}{' '}
                        / {toBnDigits(q?.marks ?? 0)}
                      </span>
                    </div>
                  </div>
                  <div className="text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                    <span>ধরন: {QUESTION_TYPE_LABELS[ans.questionType]}</span>
                    <span>
                      প্রদত্ত উত্তর:{' '}
                      <strong className="text-slate-800">
                        {ans.selectedOption || ans.responseText || 'উত্তর দেওয়া হয়নি'}
                      </strong>
                    </span>
                    {showAnswerKeys && key && (key.correctAnswer || key.expectedAnswer) && (
                      <span>
                        সঠিক/প্রত্যাশিত উত্তর:{' '}
                        <strong className="text-[#15803D]">
                          {key.correctAnswer || key.expectedAnswer}
                        </strong>
                      </span>
                    )}
                    {ans.typingStats && (
                      <span className="font-mono tabular-nums">
                        WPM: {toBnDigits(ans.typingStats.wpm)} · নির্ভুলতা:{' '}
                        {toBnDigits(ans.typingStats.accuracy)}% · সঠিক:{' '}
                        {toBnDigits(ans.typingStats.correctChars)} · ভুল:{' '}
                        {toBnDigits(ans.typingStats.incorrectChars)}
                      </span>
                    )}
                  </div>
                  {ans.evaluatorComment && (
                    <p className="mt-1 text-slate-700">মন্তব্য: {ans.evaluatorComment}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Footer / Signatures */}
      <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
        <span>মূল্যায়নের সময়: {formatTimestampBn(result.updatedAt || result.evaluatedAt)}</span>
        <div className="text-center pt-6 sm:pt-2">
          <div className="border-t border-slate-400 w-52 pt-1 text-slate-700 font-medium">
            সহকারী প্রোগ্রামার / উপজেলা আইসিটি কর্মকর্তা
          </div>
          <p className="text-[11px]">{settings.location}</p>
        </div>
      </div>
    </div>
  );

  if (embedded) return body;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/55 overflow-y-auto p-4 sm:p-8 print:static print:bg-white print:p-0">
      {body}
    </div>
  );
}

function ScoreBox({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`p-3.5 rounded-lg border ${
        highlight ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'bg-white border-slate-200'
      }`}
    >
      <span className={`text-xs block ${highlight ? 'text-slate-200' : 'text-slate-500'}`}>
        {label}
      </span>
      <span
        className={`text-lg font-bold font-mono tabular-nums mt-0.5 block ${
          highlight ? 'text-white' : 'text-slate-900'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

export function PrintableMeritSheet({
  results,
  settings,
  title = 'চূড়ান্ত ফলাফল ও মেধাতালিকা',
  onClose,
}: {
  results: ResultDoc[];
  settings: SystemSettings;
  title?: string;
  onClose: () => void;
}) {
  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;
  return (
    <div className="print-landscape fixed inset-0 z-[85] bg-slate-950/60 overflow-y-auto p-4 sm:p-6 print:static print:bg-white print:p-0">
      <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-6xl mx-auto print:border-0 print:p-0 print:max-w-none">
        <div className="no-print flex items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title} — প্রিন্ট / PDF প্রিভিউ</h2>
            <p className="text-xs text-slate-500">
              ব্রাউজারের প্রিন্ট অপশন থেকে Landscape / Save as PDF নির্বাচন করুন।
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66]"
            >
              <Printer className="w-4 h-4" />
              প্রিন্ট / PDF ডাউনলোড
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:text-slate-900"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="text-center pb-4 mb-4 border-b-2 border-[#0F294A]">
          <img
            src={logoSrc}
            alt="প্রতীক"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-full mx-auto mb-2 object-cover border border-slate-200"
          />
          <p className="text-xs text-slate-600">{settings.organizationName}</p>
          <h1 className="text-lg font-bold text-[#0F294A]">{settings.officeName}</h1>
          <p className="text-xs text-slate-600">{settings.location}</p>
          <p className="text-sm font-bold text-slate-900 mt-1">
            {settings.programName} — {title}
          </p>
        </div>

        <table className="w-full text-xs border-collapse border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="border border-slate-300 p-1.5 text-center">ক্রম</th>
              <th className="border border-slate-300 p-1.5 text-left">আবেদন আইডি</th>
              <th className="border border-slate-300 p-1.5 text-left">নাম</th>
              <th className="border border-slate-300 p-1.5 text-left">মোবাইল</th>
              <th className="border border-slate-300 p-1.5 text-left">যোগ্যতা</th>
              <th className="border border-slate-300 p-1.5 text-center">সঠিক/ভুল</th>
              <th className="border border-slate-300 p-1.5 text-right">লিখিত</th>
              <th className="border border-slate-300 p-1.5 text-right">টাইপিং</th>
              <th className="border border-slate-300 p-1.5 text-right">প্রাপ্ত নম্বর</th>
              <th className="border border-slate-300 p-1.5 text-right">%</th>
              <th className="border border-slate-300 p-1.5 text-center">সময়</th>
              <th className="border border-slate-300 p-1.5 text-center">ভঙ্গ</th>
              <th className="border border-slate-300 p-1.5 text-center">ফলাফল</th>
              <th className="border border-slate-300 p-1.5 text-center">অবস্থা</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={r.attemptId}>
                <td className="border border-slate-300 p-1.5 text-center font-mono tabular-nums">
                  {toBnDigits(i + 1)}
                </td>
                <td className="border border-slate-300 p-1.5 font-mono tabular-nums">
                  {r.applicantId}
                </td>
                <td className="border border-slate-300 p-1.5 font-medium">{r.applicantName}</td>
                <td className="border border-slate-300 p-1.5 font-mono tabular-nums">
                  {toBnDigits(r.normalizedMobile)}
                </td>
                <td className="border border-slate-300 p-1.5">{r.latestEducation || '—'}</td>
                <td className="border border-slate-300 p-1.5 text-center font-mono tabular-nums">
                  {toBnDigits(r.correctAnswers)}/{toBnDigits(r.incorrectAnswers)}
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono tabular-nums">
                  {toBnDigits(r.writtenMarks)}
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono tabular-nums">
                  {toBnDigits(r.typingMarks)}
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono font-bold tabular-nums">
                  {toBnDigits(r.obtainedMarks)}/{toBnDigits(r.totalMarks)}
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono tabular-nums">
                  {toBnDigits(r.percentage)}%
                </td>
                <td className="border border-slate-300 p-1.5 text-center font-mono tabular-nums">
                  {formatDurationSec(r.durationSec)}
                </td>
                <td className="border border-slate-300 p-1.5 text-center font-mono tabular-nums">
                  {toBnDigits(r.violationCount)}
                </td>
                <td className="border border-slate-300 p-1.5 text-center font-semibold">
                  {r.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
                </td>
                <td className="border border-slate-300 p-1.5 text-center">
                  {SELECTION_STATUS_LABELS[r.selectionStatus]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="grid grid-cols-2 gap-12 pt-16 text-center text-xs text-slate-700 print-break-inside-avoid">
          <div>
            <div className="border-t border-slate-500 w-56 mx-auto pt-1.5 font-semibold">
              সহকারী প্রোগ্রামার (সদস্য সচিব)
            </div>
            <p>{settings.officeName}</p>
          </div>
          <div>
            <div className="border-t border-slate-500 w-56 mx-auto pt-1.5 font-semibold">
              উপজেলা নির্বাহী অফিসার (সভাপতি)
            </div>
            <p>{settings.location}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
