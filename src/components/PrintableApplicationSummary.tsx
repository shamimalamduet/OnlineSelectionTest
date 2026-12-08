import React from 'react';
import { Printer, X, User as UserIcon } from 'lucide-react';
import {
  APPLICANT_STATUS_LABELS,
  COMMITMENT_QUESTIONS,
  EMBLEM_IMAGE_PATH,
  SKILL_QUESTIONS,
  type Applicant,
  type CalculatedApplicantScore,
  type RegistrationFormConfig,
  type SystemSettings,
} from '../types';
import { formatScoreBn } from '../lib/formConfig';
import { formatDateBn, formatTimestampBn, isSafeImageSrc, toBnDigits } from '../lib/utils';

interface PrintableApplicationSummaryProps {
  applicant: Applicant;
  photoDataUrl?: string | null;
  settings: SystemSettings;
  formConfig?: RegistrationFormConfig;
  scoreInfo?: CalculatedApplicantScore | null;
  onClose?: () => void;
  embedded?: boolean;
}

export function PrintableApplicationSummary({
  applicant,
  photoDataUrl,
  settings,
  formConfig,
  scoreInfo,
  onClose,
  embedded = false,
}: PrintableApplicationSummaryProps) {
  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;

  const content = (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-4xl mx-auto text-slate-900 print:border-0 print:p-0 print:max-w-none">
      {/* Toolbar (hidden on print) */}
      <div className="no-print flex items-center justify-between gap-3 pb-4 mb-6 border-b border-slate-200">
        <div>
          <h2 className="text-base font-bold text-slate-900">আবেদনপত্রের সারসংক্ষেপ (প্রিন্ট কপি)</h2>
          <p className="text-xs text-slate-500">
            প্রিন্ট ডায়ালগ থেকে &ldquo;Save as PDF&rdquo; নির্বাচন করে বাংলা PDF সংরক্ষণ করুন।
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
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

      {/* Official Government Header */}
      <div className="flex items-start justify-between gap-6 pb-5 border-b-2 border-[#0F294A]">
        <div className="flex items-center gap-4">
          <img
            src={logoSrc}
            alt="কার্যালয়ের প্রতীক"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
          />
          <div>
            <p className="text-xs font-medium text-slate-600">{settings.organizationName}</p>
            <h1 className="text-lg sm:text-xl font-bold text-[#0F294A] leading-snug">
              {settings.officeName}
            </h1>
            <p className="text-xs text-slate-600">{settings.location}</p>
            <p className="text-sm font-semibold text-slate-900 mt-1">{settings.programName}</p>
          </div>
        </div>

        {/* Passport Photo */}
        <div className="w-[100px] h-[122px] border border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
          {photoDataUrl && isSafeImageSrc(photoDataUrl) ? (
            <img
              src={photoDataUrl}
              alt={applicant.fullName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="text-center text-slate-400 p-2">
              <UserIcon className="w-7 h-7 mx-auto mb-1" />
              <span className="text-[10px] leading-tight block">পাসপোর্ট ছবি</span>
            </div>
          )}
        </div>
      </div>

      {/* Applicant ID Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-3.5 px-4 my-5 bg-[#F2F6FA] border border-slate-200 rounded-lg text-sm">
        <div>
          <span className="text-xs text-slate-500 block">আবেদনকারী আইডি (Applicant ID)</span>
          <span className="font-mono font-bold text-[#0F294A] tabular-nums">
            {applicant.applicantId}
          </span>
        </div>
        <div>
          <span className="text-xs text-slate-500 block">আবেদনের অবস্থা</span>
          <span className="font-semibold text-slate-900">
            {APPLICANT_STATUS_LABELS[applicant.status]}
          </span>
        </div>
        <div>
          <span className="text-xs text-slate-500 block">জমাদানের সময়</span>
          <span className="font-medium text-slate-800">
            {formatTimestampBn(applicant.createdAt)}
          </span>
        </div>
      </div>

      {/* 1. Personal Info */}
      <section className="mb-6 print-break-inside-avoid">
        <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
          ০১. ব্যক্তিগত তথ্য
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
          <InfoRow label="পূর্ণ নাম" value={applicant.fullName || '—'} />
          <InfoRow label="জন্ম তারিখ" value={applicant.dateOfBirth ? formatDateBn(applicant.dateOfBirth) : '—'} />
          <InfoRow label="পিতার নাম" value={applicant.fatherName || '—'} />
          <InfoRow label="লিঙ্গ" value={applicant.gender || '—'} />
          <InfoRow label="মাতার নাম" value={applicant.motherName || '—'} />
          <InfoRow label="মোবাইল নম্বর" value={toBnDigits(applicant.normalizedMobile)} mono />
          <InfoRow label="বিকল্প মোবাইল" value={toBnDigits(applicant.altMobile) || '—'} mono />
          <InfoRow label="ই-মেইল" value={applicant.email || '—'} />
          <InfoRow label="NID / জন্মনিবন্ধন" value={toBnDigits(applicant.nidOrBirthReg) || '—'} mono />
          <InfoRow
            label="উপজেলা / জেলা"
            value={[applicant.upazila, applicant.district].filter(Boolean).join(', ') || '—'}
          />
          <InfoRow label="বর্তমান ঠিকানা" value={applicant.presentAddress || '—'} full />
          <InfoRow label="স্থায়ী ঠিকানা" value={applicant.permanentAddress || '—'} full />
        </div>
      </section>

      {/* 2. Education */}
      <section className="mb-6 print-break-inside-avoid">
        <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
          ০২. শিক্ষাগত যোগ্যতা
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
          <InfoRow
            label="অর্জিত ডিগ্রি সমূহ"
            value={(applicant.qualifications || []).join(' · ')}
            full
          />
          <InfoRow label="সর্বশেষ যোগ্যতা" value={applicant.latestEducation} />
          <InfoRow label="পাসের সাল" value={toBnDigits(applicant.passingYear)} />
          <InfoRow label="শিক্ষা প্রতিষ্ঠান" value={applicant.institutionName} />
          <InfoRow label="বিভাগ / গ্রুপ" value={applicant.groupOrDept || '—'} />
          <InfoRow label="ফলাফল / GPA" value={toBnDigits(applicant.gpa) || '—'} />
        </div>
      </section>

      {/* 3. Computer & Freelancing Skills */}
      <section className="mb-6 print-break-inside-avoid">
        <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
          ০৩. কম্পিউটার ও ফ্রিল্যান্সিং দক্ষতা মূল্যায়ন
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm mb-3">
          <InfoRow label="কম্পিউটার/ল্যাপটপ" value={applicant.deviceOwnership} />
          <InfoRow label="নিয়মিত ব্যবহার" value={applicant.regularComputerUse} />
          <InfoRow label="পরিচালনার অভিজ্ঞতা" value={applicant.computerExperience} />
          <InfoRow label="বাংলা টাইপিং" value={applicant.banglaTyping} />
          <InfoRow label="ইংরেজি টাইপিং" value={applicant.englishTyping} />
          <InfoRow label="ইংরেজি টাইপিং গতি" value={applicant.englishTypingSpeed} />
        </div>
        <table className="w-full text-xs border-collapse border border-slate-200">
          <thead>
            <tr className="bg-slate-50 text-slate-700">
              <th className="text-left p-2 border border-slate-200 font-semibold">দক্ষতা বিষয়ক প্রশ্ন</th>
              <th className="text-center p-2 border border-slate-200 font-semibold w-28">উত্তর</th>
            </tr>
          </thead>
          <tbody>
            {SKILL_QUESTIONS.map((q) => (
              <tr key={q.key}>
                <td className="p-1.5 px-2 border border-slate-200">{q.label}</td>
                <td className="p-1.5 px-2 border border-slate-200 text-center font-medium">
                  {applicant.skills?.[q.key] || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 4. Commitment */}
      <section className="mb-6 print-break-inside-avoid">
        <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
          ০৪. প্রশিক্ষণ অঙ্গীকারনামা
        </h3>
        <table className="w-full text-xs border-collapse border border-slate-200">
          <tbody>
            {COMMITMENT_QUESTIONS.map((q) => (
              <tr key={q.key}>
                <td className="p-1.5 px-2 border border-slate-200">{q.label}</td>
                <td className="p-1.5 px-2 border border-slate-200 text-center font-semibold w-24">
                  {applicant.commitment?.[q.key] || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 5. Additional Info */}
      {(applicant.motivation || applicant.aboutSelf || applicant.specialSkills) && (
        <section className="mb-6 print-break-inside-avoid text-sm space-y-2">
          <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-2 border-b border-slate-200">
            ০৫. অতিরিক্ত তথ্য
          </h3>
          {applicant.motivation && (
            <p>
              <span className="font-semibold text-slate-700">আগ্রহের কারণ: </span>
              {applicant.motivation}
            </p>
          )}
          {applicant.aboutSelf && (
            <p>
              <span className="font-semibold text-slate-700">নিজের সম্পর্কে: </span>
              {applicant.aboutSelf}
            </p>
          )}
          {applicant.specialSkills && (
            <p>
              <span className="font-semibold text-slate-700">বিশেষ দক্ষতা: </span>
              {applicant.specialSkills}
            </p>
          )}
        </section>
      )}

      {/* Custom Fields (if submitted) */}
      {applicant.customFields && Object.keys(applicant.customFields).length > 0 && (
        <section className="mb-6 print-break-inside-avoid">
          <h3 className="text-sm font-bold text-[#0F294A] pb-1.5 mb-3 border-b border-slate-200">
            অতিরিক্ত নির্ধারিত তথ্য
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            {Object.entries(applicant.customFields).map(([cfId, val]) => {
              const label =
                formConfig?.customFields.find((c) => c.id === cfId)?.label || cfId;
              return <InfoRow key={cfId} label={label} value={val || '—'} />;
            })}
          </div>
        </section>
      )}

      {/* Admin-only Screening Score Summary */}
      {scoreInfo && (
        <section className="mb-6 print-break-inside-avoid rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200">
            <h3 className="text-xs font-bold text-[#0F294A]">
              প্রশাসনিক প্রাথমিক স্ক্রিনিং স্কোর (অফিস ব্যবহারের জন্য)
            </h3>
            <span className="text-sm font-bold text-[#0F294A] tabular-nums">
              {formatScoreBn(scoreInfo.total)} / {formatScoreBn(scoreInfo.maxPossible)}
            </span>
          </div>
          {scoreInfo.breakdown.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
              {scoreInfo.breakdown.map((b, i) => (
                <span key={`${b.label}-${i}`} className="tabular-nums">
                  {b.label} ({b.value}): <strong>+{formatScoreBn(b.points)}</strong>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Declaration & Signature */}
      <div className="pt-4 border-t border-slate-200 text-xs text-slate-600 print-break-inside-avoid">
        <p className="mb-8">
          <strong className="text-slate-900">ঘোষণা:</strong> &ldquo;আমি নিশ্চিত করছি যে, আবেদনপত্রে
          প্রদত্ত সকল তথ্য সঠিক এবং আমি প্রশিক্ষণের নিয়ম-কানুন মেনে চলতে সম্মত।&rdquo; (সম্মত: হ্যাঁ)
        </p>
        <div className="grid grid-cols-2 gap-8 pt-6 text-center text-slate-700">
          <div>
            <div className="border-t border-slate-400 w-48 mx-auto pt-1.5">আবেদনকারীর স্বাক্ষর</div>
          </div>
          <div>
            <div className="border-t border-slate-400 w-56 mx-auto pt-1.5">
              যাচাইকারী কর্মকর্তার স্বাক্ষর
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/55 overflow-y-auto p-4 sm:p-8 print:static print:bg-white print:p-0">
      {content}
    </div>
  );
}

function InfoRow({
  label,
  value,
  full = false,
  mono = false,
}: {
  label: string;
  value: string;
  full?: boolean;
  mono?: boolean;
}) {
  return (
    <div className={`flex gap-2 py-1 border-b border-slate-100 ${full ? 'sm:col-span-2' : ''}`}>
      <span className="text-slate-500 w-36 shrink-0">{label}:</span>
      <span className={`font-medium text-slate-900 ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </span>
    </div>
  );
}
