import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { CheckCircle2, Upload, User as UserIcon, AlertCircle, ArrowLeft } from 'lucide-react';
import { db, isQuotaExceededError } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import {
  COMMITMENT_QUESTIONS,
  DEVICE_OPTIONS,
  EXPERIENCE_OPTIONS,
  QUALIFICATION_OPTIONS,
  SKILL_QUESTIONS,
  TYPING_SPEED_OPTIONS,
  type Applicant,
  type ApplicantCommitmentMap,
  type ApplicantSkillsMap,
  type GenderOption,
  type TriSkillOption,
  type YesNoOption,
} from '../types';
import {
  compressPassportPhoto,
  generateApplicantId,
  normalizeBdMobile,
  toEnDigits,
} from '../lib/utils';
import { PrintableApplicationSummary } from './PrintableApplicationSummary';

interface StudentRegistrationFormProps {
  onSuccess: (applicant: Applicant, photoDataUrl: string | null) => void;
  onCancel?: () => void;
}

const DEFAULT_SKILLS: ApplicantSkillsMap = {
  msWord: 'না',
  msExcel: 'না',
  sendEmail: 'না',
  internetBrowsing: 'না',
  googleDrive: 'না',
  priorOnlineTraining: 'না',
  priorFreelancing: 'না',
  knowMarketplaces: 'না',
  knowFreelancingFields: 'না',
};

const DEFAULT_COMMITMENT: ApplicantCommitmentMap = {
  full30Days: 'হ্যাঁ',
  punctualDaily: 'হ্যাঁ',
  regularPractice: 'হ্যাঁ',
  fourToSixHours: 'হ্যাঁ',
  regularClassPledge: 'হ্যাঁ',
  useOwnComputer: 'হ্যাঁ',
  continueFreelancing: 'হ্যাঁ',
};

export function StudentRegistrationForm({
  onSuccess,
  onCancel,
}: StudentRegistrationFormProps) {
  const { user, settings, notify, loginWithGoogle, setQuotaExceeded } = useApp();

  // Personal Information (14 fields)
  const [fullName, setFullName] = useState(user?.displayName || '');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<GenderOption>('পুরুষ');
  const [mobile, setMobile] = useState('');
  const [altMobile, setAltMobile] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [presentAddress, setPresentAddress] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [sameAddress, setSameAddress] = useState(false);
  const [upazila, setUpazila] = useState('আখাউড়া');
  const [district, setDistrict] = useState('ব্রাহ্মণবাড়িয়া');
  const [nidOrBirthReg, setNidOrBirthReg] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState('');

  // Educational Qualification
  const [qualifications, setQualifications] = useState<string[]>(['HSC / সমমান']);
  const [latestEducation, setLatestEducation] = useState('HSC / সমমান');
  const [institutionName, setInstitutionName] = useState('');
  const [passingYear, setPassingYear] = useState('');
  const [groupOrDept, setGroupOrDept] = useState('');
  const [gpa, setGpa] = useState('');

  // Computer & Freelancing Skills
  const [deviceOwnership, setDeviceOwnership] = useState<string>(DEVICE_OPTIONS[0]);
  const [regularComputerUse, setRegularComputerUse] = useState<YesNoOption>('হ্যাঁ');
  const [computerExperience, setComputerExperience] = useState<string>(EXPERIENCE_OPTIONS[1]);
  const [banglaTyping, setBanglaTyping] = useState<YesNoOption>('না');
  const [englishTyping, setEnglishTyping] = useState<YesNoOption>('হ্যাঁ');
  const [englishTypingSpeed, setEnglishTypingSpeed] = useState<string>(TYPING_SPEED_OPTIONS[1]);
  const [skills, setSkills] = useState<ApplicantSkillsMap>(DEFAULT_SKILLS);

  // Training Commitment
  const [commitment, setCommitment] = useState<ApplicantCommitmentMap>(DEFAULT_COMMITMENT);

  // Additional info & declaration
  const [motivation, setMotivation] = useState('');
  const [aboutSelf, setAboutSelf] = useState('');
  const [specialSkills, setSpecialSkills] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdRecord, setCreatedRecord] = useState<Applicant | null>(null);

  if (!settings.registrationOpen) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
        <AlertCircle className="w-10 h-10 text-amber-600 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">আবেদন নিবন্ধন সাময়িকভাবে বন্ধ রয়েছে</h2>
        <p className="text-sm text-slate-600 mb-5">
          বর্তমানে নতুন আবেদন গ্রহণ বন্ধ আছে। পরবর্তী বিজ্ঞপ্তির জন্য উপজেলা তথ্য ও যোগাযোগ প্রযুক্তি
          কার্যালয়ের নোটিশ অনুসরণ করুন।
        </p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg"
          >
            মূল পাতায় ফিরে যান
          </button>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-xl font-bold text-[#0F294A] mb-2">
          নিবন্ধনের পূর্বে অ্যাকাউন্ট যাচাই করুন
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          আপনার আবেদনপত্র, প্রবেশপত্র এবং অনলাইন বাছাই পরীক্ষার নিরাপত্তা নিশ্চিত করতে Google
          অ্যাকাউন্টের মাধ্যমে সাইন-ইন করে ফরম পূরণ করুন।
        </p>
        <div className="flex items-center justify-center gap-3">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              ফিরে যান
            </button>
          )}
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors"
          >
            Google দিয়ে লগইন করুন
          </button>
        </div>
      </div>
    );
  }

  if (createdRecord) {
    return (
      <div className="space-y-6">
        <div className="no-print max-w-4xl mx-auto bg-[#ECFDF3] border border-[#BBF7D0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-lg font-bold text-[#14532D]">
                আপনার নিবন্ধন সফলভাবে সম্পন্ন হয়েছে!
              </h2>
              <p className="text-sm text-[#166534] mt-0.5">
                আপনার আবেদন আইডি:{' '}
                <strong className="font-mono tabular-nums">{createdRecord.applicantId}</strong>।
                ভবিষ্যৎ প্রয়োজন ও পরীক্ষার জন্য নিচের সারসংক্ষেপটি প্রিন্ট বা PDF হিসেবে সংরক্ষণ করুন।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSuccess(createdRecord, photoDataUrl)}
            className="px-4 py-2 bg-[#15803D] text-white text-sm font-semibold rounded-lg hover:bg-[#166534] whitespace-nowrap shrink-0"
          >
            আমার ড্যাশবোর্ডে যান
          </button>
        </div>

        <PrintableApplicationSummary
          applicant={createdRecord}
          photoDataUrl={photoDataUrl}
          settings={settings}
          embedded
        />
      </div>
    );
  }

  const toggleQualification = (q: string) => {
    setQualifications((prev) =>
      prev.includes(q) ? prev.filter((item) => item !== q) : [...prev, q]
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    try {
      const compressed = await compressPassportPhoto(file);
      setPhotoDataUrl(compressed);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'ছবি আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const normalizedMobile = normalizeBdMobile(mobile);
    if (!normalizedMobile) {
      setFormError('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }

    if (altMobile.trim() && !normalizeBdMobile(altMobile)) {
      setFormError('বিকল্প মোবাইল নম্বরটি সঠিক বাংলাদেশি নম্বর হতে হবে (অথবা খালি রাখুন)।');
      return;
    }

    if (fullName.trim().length < 2 || fatherName.trim().length < 2 || motherName.trim().length < 2) {
      setFormError('আবেদনকারী, পিতা ও মাতার পূর্ণ নাম সঠিকভাবে লিখুন।');
      return;
    }

    if (!dateOfBirth) {
      setFormError('জন্ম তারিখ নির্বাচন করুন।');
      return;
    }

    const finalPermanent = sameAddress ? presentAddress.trim() : permanentAddress.trim();
    if (presentAddress.trim().length < 2 || finalPermanent.length < 2) {
      setFormError('বর্তমান ও স্থায়ী ঠিকানা সম্পূর্ণভাবে লিখুন।');
      return;
    }

    if (qualifications.length === 0) {
      setFormError('কমপক্ষে একটি শিক্ষাগত যোগ্যতা নির্বাচন করুন।');
      return;
    }

    const cleanYear = toEnDigits(passingYear).replace(/\D/g, '');
    if (cleanYear.length !== 4 || Number(cleanYear) < 1980 || Number(cleanYear) > 2030) {
      setFormError('সঠিক ৪ ডিজিটের পাসের সাল লিখুন (যেমন: 2023)।');
      return;
    }

    if (!declarationAccepted) {
      setFormError('আবেদন জমা দিতে হলে বাধ্যতামূলক ঘোষণায় টিক চিহ্ন দিতে হবে।');
      return;
    }

    setSubmitting(true);
    const applicantId = generateApplicantId();
    const allCommitmentsYes = Object.values(commitment).every((v) => v === 'হ্যাঁ');

    const applicantPayload = {
      applicantId,
      ownerUid: user.uid,
      ownerEmail: (user.email || '').slice(0, 160),
      fullName: fullName.trim().slice(0, 160),
      fatherName: fatherName.trim().slice(0, 160),
      motherName: motherName.trim().slice(0, 160),
      dateOfBirth: dateOfBirth.slice(0, 20),
      gender,
      mobile: mobile.trim().slice(0, 20),
      normalizedMobile,
      altMobile: altMobile.trim().slice(0, 20),
      email: email.trim().slice(0, 160),
      presentAddress: presentAddress.trim().slice(0, 500),
      permanentAddress: finalPermanent.slice(0, 500),
      upazila: upazila.trim().slice(0, 100),
      district: district.trim().slice(0, 100),
      nidOrBirthReg: toEnDigits(nidOrBirthReg).trim().slice(0, 40),
      hasPhoto: Boolean(photoDataUrl),
      qualifications,
      latestEducation: latestEducation.trim().slice(0, 100),
      institutionName: institutionName.trim().slice(0, 200),
      passingYear: cleanYear,
      groupOrDept: groupOrDept.trim().slice(0, 120),
      gpa: gpa.trim().slice(0, 20),
      deviceOwnership,
      regularComputerUse,
      computerExperience,
      banglaTyping,
      englishTyping,
      englishTypingSpeed,
      skills,
      commitment,
      allCommitmentsYes,
      motivation: motivation.trim().slice(0, 2000),
      aboutSelf: aboutSelf.trim().slice(0, 1500),
      specialSkills: specialSkills.trim().slice(0, 1000),
      declarationAccepted: true,
      status: 'pending' as const,
      adminNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      // Atomic batch guarantees: 1 normalized Bangladesh mobile number = 1 registration
      const batch = writeBatch(db);
      batch.set(doc(db, 'mobileLocks', normalizedMobile), {
        normalizedMobile,
        applicantId,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'applicants', applicantId), applicantPayload);
      await batch.commit();

      // Store compressed passport photo in isolated subcollection to keep list queries fast
      if (photoDataUrl) {
        try {
          await setDoc(doc(db, 'applicants', applicantId, 'private', 'photo'), {
            applicantId,
            ownerUid: user.uid,
            photoDataUrl,
            updatedAt: serverTimestamp(),
          });
        } catch (photoErr) {
          console.error('Photo save error:', photoErr);
          notify('আবেদন জমা হয়েছে, তবে ছবি সংরক্ষণে সাময়িক সমস্যা হয়েছে।', 'warning');
        }
      }

      const localRecord: Applicant = {
        ...(applicantPayload as unknown as Applicant),
      };
      setCreatedRecord(localRecord);
      notify(`আবেদন সফল! আপনার আইডি: ${applicantId}`, 'success');
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
        setFormError('ডাটাবেস কোটা পূর্ণ হয়েছে। অনুগ্রহ করে পরে চেষ্টা করুন।');
      } else {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
          setFormError(
            'এই মোবাইল নম্বর দিয়ে ইতিমধ্যেই একটি আবেদন নিবন্ধিত আছে (অথবা কোনো তথ্য সঠিক ফরম্যাটে নেই)। একই মোবাইল নম্বর দিয়ে একাধিক আবেদন করা যাবে না।'
          );
        } else {
          setFormError('আবেদন জমা দিতে সমস্যা হয়েছে। ইন্টারনেট সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Form Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {settings.officeName} · {settings.location}
            </p>
            <h1 className="text-2xl font-bold text-[#0F294A] mt-1">
              প্রশিক্ষণার্থী নিবন্ধন ফরম
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              তারকাচিহ্নিত (*) ঘরগুলো পূরণ করা বাধ্যতামূলক। একটি মোবাইল নম্বর দিয়ে কেবল একবারই আবেদন
              করা যাবে।
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              ফিরে যান
            </button>
          )}
        </div>
      </div>

      {formError && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl p-4 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {/* Section 1: Personal Information */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-lg font-bold text-[#0F294A]">০১. ব্যক্তিগত তথ্য</h2>
          <p className="text-xs text-slate-500">
            জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন অনুযায়ী সঠিক তথ্য প্রদান করুন।
          </p>
        </div>

        {/* Passport Photo Upload */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pb-4 border-b border-slate-100">
          <div className="w-24 h-28 rounded-lg border border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
            {photoDataUrl ? (
              <img
                src={photoDataUrl}
                alt="পাসপোর্ট ছবি প্রিভিউ"
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-9 h-9 text-slate-300" />
            )}
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-800 mb-1">
              ১৪. পাসপোর্ট সাইজ ছবি আপলোড
            </label>
            <p className="text-xs text-slate-500 mb-2.5">
              সদ্য তোলা স্পষ্ট ছবি (JPG, PNG বা WebP)। সিস্টেম স্বয়ংক্রিয়ভাবে ছবিটি অপ্টিমাইজ করবে।
            </p>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0F294A] bg-[#F2F6FA] border border-slate-300 rounded-lg hover:bg-[#E7EEF6] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {photoDataUrl ? 'ছবি পরিবর্তন করুন' : 'ছবি নির্বাচন করুন'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
              {photoDataUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoDataUrl(null)}
                  className="text-xs text-red-700 hover:underline"
                >
                  ছবি মুছুন
                </button>
              )}
            </div>
            {photoError && <p className="text-xs text-red-700 mt-1.5">{photoError}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="১. আবেদনকারীর পূর্ণ নাম *" required>
            <input
              type="text"
              required
              maxLength={160}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="যেমন: মোঃ তানভীর আহমেদ"
              className={inputCls}
            />
          </Field>
          <Field label="২. পিতার নাম *" required>
            <input
              type="text"
              required
              maxLength={160}
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
              placeholder="পিতার পূর্ণ নাম লিখুন"
              className={inputCls}
            />
          </Field>
          <Field label="৩. মাতার নাম *" required>
            <input
              type="text"
              required
              maxLength={160}
              value={motherName}
              onChange={(e) => setMotherName(e.target.value)}
              placeholder="মাতার পূর্ণ নাম লিখুন"
              className={inputCls}
            />
          </Field>
          <Field label="৪. জন্ম তারিখ *" required>
            <input
              type="date"
              required
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="৫. লিঙ্গ *" required>
            <select
              required
              value={gender}
              onChange={(e) => setGender(e.target.value as GenderOption)}
              className={inputCls}
            >
              <option value="পুরুষ">পুরুষ</option>
              <option value="নারী">নারী</option>
              <option value="অন্যান্য">অন্যান্য</option>
            </select>
          </Field>
          <Field label="৬. মোবাইল নম্বর (সচল ও ইউনিক) *" required>
            <input
              type="tel"
              required
              maxLength={18}
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="017XXXXXXXX"
              className={`${inputCls} font-mono tabular-nums`}
            />
          </Field>
          <Field label="৭. বিকল্প মোবাইল নম্বর">
            <input
              type="tel"
              maxLength={18}
              value={altMobile}
              onChange={(e) => setAltMobile(e.target.value)}
              placeholder="018XXXXXXXX (ঐচ্ছিক)"
              className={`${inputCls} font-mono tabular-nums`}
            />
          </Field>
          <Field label="৮. ই-মেইল ঠিকানা *" required>
            <input
              type="email"
              required
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@gmail.com"
              className={inputCls}
            />
          </Field>
          <Field label="১১. উপজেলা *" required>
            <input
              type="text"
              required
              maxLength={100}
              value={upazila}
              onChange={(e) => setUpazila(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="১২. জেলা *" required>
            <input
              type="text"
              required
              maxLength={100}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="md:col-span-2">
            <Field label="১৩. জাতীয় পরিচয়পত্র নম্বর অথবা জন্মনিবন্ধন নম্বর (প্রযোজ্য হলে)">
              <input
                type="text"
                maxLength={40}
                value={nidOrBirthReg}
                onChange={(e) => setNidOrBirthReg(e.target.value)}
                placeholder="১০/১৩/১৭ ডিজিটের NID বা জন্মনিবন্ধন নম্বর"
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label="৯. বর্তমান ঠিকানা *" required>
              <textarea
                required
                rows={2}
                maxLength={500}
                value={presentAddress}
                onChange={(e) => {
                  setPresentAddress(e.target.value);
                  if (sameAddress) setPermanentAddress(e.target.value);
                }}
                placeholder="গ্রাম/মহল্লা, ওয়ার্ড/ইউনিয়ন, ডাকঘর"
                className={inputCls}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-medium text-slate-800">১০. স্থায়ী ঠিকানা *</label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sameAddress}
                  onChange={(e) => {
                    setSameAddress(e.target.checked);
                    if (e.target.checked) setPermanentAddress(presentAddress);
                  }}
                  className="rounded border-slate-300 text-[#0F294A]"
                />
                বর্তমান ঠিকানার অনুরূপ
              </label>
            </div>
            <textarea
              required
              rows={2}
              maxLength={500}
              disabled={sameAddress}
              value={sameAddress ? presentAddress : permanentAddress}
              onChange={(e) => setPermanentAddress(e.target.value)}
              placeholder="গ্রাম/মহল্লা, ওয়ার্ড/ইউনিয়ন, ডাকঘর"
              className={`${inputCls} disabled:bg-slate-50`}
            />
          </div>
        </div>
      </section>

      {/* Section 2: Educational Qualification */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-lg font-bold text-[#0F294A]">০২. শিক্ষাগত যোগ্যতা</h2>
          <p className="text-xs text-slate-500">
            আপনি একাধিক অর্জিত শিক্ষাগত যোগ্যতা নির্বাচন করতে পারবেন।
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-800 mb-2">
            অর্জিত শিক্ষাগত যোগ্যতা নির্বাচন করুন (একাধিক প্রযোজ্য) *
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {QUALIFICATION_OPTIONS.map((q) => {
              const checked = qualifications.includes(q);
              return (
                <label
                  key={q}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#F2F6FA] border-[#0F294A] text-[#0F294A]'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleQualification(q)}
                    className="rounded border-slate-300 text-[#0F294A]"
                  />
                  <span>{q}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="সর্বশেষ শিক্ষাগত যোগ্যতা *" required>
            <select
              required
              value={latestEducation}
              onChange={(e) => setLatestEducation(e.target.value)}
              className={inputCls}
            >
              {QUALIFICATION_OPTIONS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </Field>
          <Field label="শিক্ষা প্রতিষ্ঠানের নাম *" required>
            <input
              type="text"
              required
              maxLength={200}
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              placeholder="স্কুল / কলেজ / বিশ্ববিদ্যালয়ের নাম"
              className={inputCls}
            />
          </Field>
          <Field label="পাসের সাল *" required>
            <input
              type="text"
              required
              maxLength={4}
              value={passingYear}
              onChange={(e) => setPassingYear(e.target.value)}
              placeholder="যেমন: 2023"
              className={`${inputCls} font-mono tabular-nums`}
            />
          </Field>
          <Field label="বিভাগ / গ্রুপ">
            <input
              type="text"
              maxLength={120}
              value={groupOrDept}
              onChange={(e) => setGroupOrDept(e.target.value)}
              placeholder="বিজ্ঞান / মানবিক / ব্যবসায় শিক্ষা / সিএসই"
              className={inputCls}
            />
          </Field>
          <Field label="ফলাফল / GPA (ঐচ্ছিক)">
            <input
              type="text"
              maxLength={20}
              value={gpa}
              onChange={(e) => setGpa(e.target.value)}
              placeholder="যেমন: 4.50 / 3.65"
              className={`${inputCls} font-mono tabular-nums`}
            />
          </Field>
        </div>
      </section>

      {/* Section 3: Computer & Freelancing Skills Assessment */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-lg font-bold text-[#0F294A]">
            ০৩. কম্পিউটার ও ফ্রিল্যান্সিং দক্ষতা মূল্যায়ন
          </h2>
          <p className="text-xs text-slate-500">সঠিক ও বাস্তবসম্মত তথ্য প্রদান করুন।</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="১. আপনার কি নিজস্ব Laptop বা Desktop Computer আছে? *" required>
            <select
              value={deviceOwnership}
              onChange={(e) => setDeviceOwnership(e.target.value)}
              className={inputCls}
            >
              {DEVICE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>
          <Field label="২. আপনি কি নিয়মিত কম্পিউটার ব্যবহার করেন? *" required>
            <div className="flex gap-3 pt-1">
              {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                <RadioChoice
                  key={opt}
                  name="regularComputerUse"
                  label={opt}
                  checked={regularComputerUse === opt}
                  onChange={() => setRegularComputerUse(opt)}
                />
              ))}
            </div>
          </Field>
          <Field label="৩. কম্পিউটার পরিচালনায় আপনার অভিজ্ঞতা কেমন? *" required>
            <select
              value={computerExperience}
              onChange={(e) => setComputerExperience(e.target.value)}
              className={inputCls}
            >
              {EXPERIENCE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>
          <Field label="৪. আপনি কি বাংলা টাইপিং জানেন? *" required>
            <div className="flex gap-3 pt-1">
              {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                <RadioChoice
                  key={opt}
                  name="banglaTyping"
                  label={opt}
                  checked={banglaTyping === opt}
                  onChange={() => setBanglaTyping(opt)}
                />
              ))}
            </div>
          </Field>
          <Field label="৫. আপনি কি ইংরেজি টাইপিং জানেন? *" required>
            <div className="flex gap-3 pt-1">
              {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                <RadioChoice
                  key={opt}
                  name="englishTyping"
                  label={opt}
                  checked={englishTyping === opt}
                  onChange={() => setEnglishTyping(opt)}
                />
              ))}
            </div>
          </Field>
          <Field label="৬. আপনার আনুমানিক ইংরেজি টাইপিং গতি কত? *" required>
            <select
              value={englishTypingSpeed}
              onChange={(e) => setEnglishTypingSpeed(e.target.value)}
              className={inputCls}
            >
              {TYPING_SPEED_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {/* Questions 7–15 Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="text-left py-2.5 px-4 font-semibold">প্রশ্ন (৭–১৫)</th>
                <th className="text-center py-2.5 px-3 font-semibold w-20">হ্যাঁ</th>
                <th className="text-center py-2.5 px-3 font-semibold w-24">মোটামুটি</th>
                <th className="text-center py-2.5 px-3 font-semibold w-20">না</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SKILL_QUESTIONS.map((q) => (
                <tr key={q.key} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 text-slate-800">{q.label}</td>
                  {(['হ্যাঁ', 'মোটামুটি', 'না'] as TriSkillOption[]).map((val) => (
                    <td key={val} className="text-center py-2.5 px-3">
                      <input
                        type="radio"
                        name={`skill_${q.key}`}
                        checked={skills[q.key] === val}
                        onChange={() => setSkills((prev) => ({ ...prev, [q.key]: val }))}
                        className="w-4 h-4 text-[#0F294A] cursor-pointer"
                        aria-label={`${q.label} - ${val}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Training Commitment */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-lg font-bold text-[#0F294A]">০৪. প্রশিক্ষণ অঙ্গীকার (Training Commitment)</h2>
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="text-left py-2.5 px-4 font-semibold">অঙ্গীকার বিষয়ক প্রশ্ন</th>
                <th className="text-center py-2.5 px-3 font-semibold w-20">হ্যাঁ</th>
                <th className="text-center py-2.5 px-3 font-semibold w-20">না</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {COMMITMENT_QUESTIONS.map((q) => (
                <tr key={q.key} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 text-slate-800">{q.label}</td>
                  {(['হ্যাঁ', 'না'] as YesNoOption[]).map((val) => (
                    <td key={val} className="text-center py-2.5 px-3">
                      <input
                        type="radio"
                        name={`commit_${q.key}`}
                        checked={commitment[q.key] === val}
                        onChange={() => setCommitment((prev) => ({ ...prev, [q.key]: val }))}
                        className="w-4 h-4 text-[#0F294A] cursor-pointer"
                        aria-label={`${q.label} - ${val}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 5: Additional Information & Declaration */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-lg font-bold text-[#0F294A]">০৫. অতিরিক্ত তথ্য ও ঘোষণা</h2>
        </div>

        <Field label="প্রশিক্ষণে অংশগ্রহণের আগ্রহের কারণ">
          <textarea
            rows={3}
            maxLength={2000}
            value={motivation}
            onChange={(e) => setMotivation(e.target.value)}
            placeholder="কেন এই ফ্রিল্যান্সিং প্রশিক্ষণে অংশগ্রহণ করতে চান তা সংক্ষেপে লিখুন..."
            className={inputCls}
          />
        </Field>
        <Field label="নিজের সম্পর্কে সংক্ষিপ্ত বিবরণ">
          <textarea
            rows={2}
            maxLength={1500}
            value={aboutSelf}
            onChange={(e) => setAboutSelf(e.target.value)}
            placeholder="আপনার লক্ষ্য ও বর্তমান অবস্থা সম্পর্কে সংক্ষেপে লিখুন..."
            className={inputCls}
          />
        </Field>
        <Field label="বিশেষ কোনো দক্ষতা থাকলে উল্লেখ করুন">
          <input
            type="text"
            maxLength={1000}
            value={specialSkills}
            onChange={(e) => setSpecialSkills(e.target.value)}
            placeholder="যেমন: Photoshop, Canva, HTML/CSS, Video Editing, ইংরেজি দক্ষতা"
            className={inputCls}
          />
        </Field>

        <div className="pt-3 border-t border-slate-200">
          <label className="flex items-start gap-3 p-4 rounded-lg bg-[#F2F6FA] border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={declarationAccepted}
              onChange={(e) => setDeclarationAccepted(e.target.checked)}
              className="mt-1 w-4 h-4 rounded border-slate-400 text-[#0F294A] shrink-0"
            />
            <span className="text-sm font-medium text-slate-900 leading-relaxed">
              &ldquo;আমি নিশ্চিত করছি যে, আবেদনপত্রে প্রদত্ত সকল তথ্য সঠিক এবং আমি প্রশিক্ষণের
              নিয়ম-কানুন মেনে চলতে সম্মত।&rdquo; *
            </span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
            >
              বাতিল
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="px-7 py-2.5 text-sm font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] transition-colors disabled:opacity-60"
          >
            {submitting ? 'আবেদন জমা হচ্ছে...' : 'আবেদন জমা দিন'}
          </button>
        </div>
      </section>
    </form>
  );
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none transition-colors';

function Field({
  label,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-800 mb-1">{label}</label>
      {children}
    </div>
  );
}

function RadioChoice({
  name,
  label,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
        checked
          ? 'bg-[#F2F6FA] border-[#0F294A] text-[#0F294A]'
          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="w-4 h-4 text-[#0F294A]"
      />
      <span>{label}</span>
    </label>
  );
}
