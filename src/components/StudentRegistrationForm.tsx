import React, { useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  db,
  getFirebaseErrorCode,
  isEmbeddedInIframe,
  isPermissionDeniedError,
  isQuotaExceededError,
} from '../lib/firebase';
import { FORM_THEME_PRESETS } from '../lib/formConfig';
import {
  compressPassportPhoto,
  generateApplicantId,
  isSafeImageSrc,
  normalizeBdMobile,
  toBnDigits,
  toEnDigits,
} from '../lib/utils';
import {
  COMMITMENT_QUESTIONS,
  DEVICE_OPTIONS,
  EMBLEM_IMAGE_PATH,
  EXPERIENCE_OPTIONS,
  QUALIFICATION_OPTIONS,
  SKILL_QUESTIONS,
  TYPING_SPEED_OPTIONS,
  type Applicant,
  type ApplicantCommitmentMap,
  type ApplicantSkillsMap,
  type BuiltInFieldKey,
  type CustomFieldDef,
  type FormSectionId,
  type GenderOption,
  type RegistrationFormConfig,
  type TriSkillOption,
  type YesNoOption,
} from '../types';
import { GoogleAuthErrorAlert } from './GoogleAuthErrorAlert';
import { PrintableApplicationSummary } from './PrintableApplicationSummary';

interface StudentRegistrationFormProps {
  onSuccess: (applicant: Applicant, photoDataUrl: string | null) => void;
  onCancel?: () => void;
  previewConfig?: RegistrationFormConfig;
  customConfig?: RegistrationFormConfig;
  formId?: string;
  formTitle?: string;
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
  previewConfig,
  customConfig,
  formId,
  formTitle,
}: StudentRegistrationFormProps) {
  const {
    user,
    settings,
    formConfig: liveFormConfig,
    notify,
    googleAuthLoading,
    lastGoogleAuthError,
    clearGoogleAuthError,
    loginWithGoogle,
    setQuotaExceeded,
  } = useApp();

  const isPreview = Boolean(previewConfig);
  const cfg = previewConfig || customConfig || liveFormConfig;
  const design = cfg.design;
  const theme = FORM_THEME_PRESETS[design.themePreset] || FORM_THEME_PRESETS.navy;

  // Personal Information (14 fields)
  const [fullName, setFullName] = useState(isPreview ? '' : user?.displayName || '');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<GenderOption>('পুরুষ');
  const [mobile, setMobile] = useState('');
  const [altMobile, setAltMobile] = useState('');
  const [email, setEmail] = useState(isPreview ? '' : user?.email || '');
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
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  // Stepped wizard index
  const [stepIdx, setStepIdx] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [previewSuccessMsg, setPreviewSuccessMsg] = useState('');
  const [createdRecord, setCreatedRecord] = useState<Applicant | null>(null);

  const isSecVisible = (secId: FormSectionId) =>
    secId === 'personal' ? true : Boolean(cfg.sections[secId]?.visible);

  const f = (key: BuiltInFieldKey) => cfg.fields[key];
  const isVis = (key: BuiltInFieldKey) => {
    const field = cfg.fields[key];
    if (!field) return false;
    return field.visible && isSecVisible(field.section);
  };
  const isReq = (key: BuiltInFieldKey) => isVis(key) && Boolean(cfg.fields[key]?.required);

  const customFieldsBySection = useMemo(() => {
    const grouped: Record<FormSectionId, CustomFieldDef[]> = {
      personal: [],
      education: [],
      skills: [],
      commitment: [],
      additional: [],
    };
    cfg.customFields.forEach((cf) => {
      if (cf.visible && grouped[cf.section]) {
        grouped[cf.section].push(cf);
      }
    });
    return grouped;
  }, [cfg.customFields]);

  const visibleSections = useMemo<FormSectionId[]>(() => {
    return cfg.sectionOrder.filter((secId) => {
      if (!isSecVisible(secId)) return false;
      if (secId === 'personal' || secId === 'additional') return true;
      const hasBuiltIn = (Object.keys(cfg.fields) as BuiltInFieldKey[]).some(
        (k) => cfg.fields[k].section === secId && cfg.fields[k].visible
      );
      const hasCustom = customFieldsBySection[secId].length > 0;
      return hasBuiltIn || hasCustom;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, customFieldsBySection]);

  // Clamp stepIdx when admin toggles sections during live preview
  const safeStepIdx = Math.min(stepIdx, Math.max(0, visibleSections.length - 1));

  if (!isPreview && !settings.registrationOpen) {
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
            className={`px-4 py-2 text-white text-sm font-semibold rounded-lg ${theme.primaryBg}`}
          >
            মূল পাতায় ফিরে যান
          </button>
        )}
      </div>
    );
  }

  if (!isPreview && (!user || !user.emailVerified)) {
    const inIframe = isEmbeddedInIframe();
    const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
    return (
      <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className={`text-xl font-bold mb-2 ${theme.headingText}`}>
          নিবন্ধনের পূর্বে অ্যাকাউন্ট যাচাই করুন
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          আপনার আবেদনপত্র, প্রবেশপত্র এবং অনলাইন বাছাই পরীক্ষার নিরাপত্তা নিশ্চিত করতে Google
          অ্যাকাউন্টের মাধ্যমে সাইন-ইন করে ফরম পূরণ করুন।
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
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
            disabled={googleAuthLoading}
            onClick={() => void loginWithGoogle()}
            className={`inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white rounded-lg transition-colors disabled:opacity-60 ${theme.primaryBg} ${theme.primaryBgHover}`}
          >
            {googleAuthLoading && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            )}
            {googleAuthLoading ? 'Google লগইন চালু হচ্ছে...' : 'Google দিয়ে লগইন করুন'}
          </button>
        </div>

        <GoogleAuthErrorAlert error={lastGoogleAuthError} onDismiss={clearGoogleAuthError} />

        {inIframe && !lastGoogleAuthError && currentUrl && (
          <p className="mt-5 text-xs text-slate-500">
            পপ-আপ না খুললে{' '}
            <a
              href={currentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#0F294A] underline hover:text-[#173B66]"
            >
              নতুন ট্যাবে পোর্টালটি খুলে
            </a>{' '}
            লগইন করুন।
          </p>
        )}
      </div>
    );
  }

  if (!isPreview && createdRecord) {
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
          formConfig={cfg}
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

  const validateSection = (secId: FormSectionId): string | null => {
    if (secId === 'personal') {
      if (isReq('photo') && !photoDataUrl) {
        return `${f('photo').label} আপলোড করা বাধ্যতামূলক।`;
      }
      if (fullName.trim().length < 2) {
        return `${f('fullName').label} সঠিকভাবে লিখুন (কমপক্ষে ২ অক্ষর)।`;
      }
      if (isReq('fatherName') && fatherName.trim().length < 2) {
        return `${f('fatherName').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('motherName') && motherName.trim().length < 2) {
        return `${f('motherName').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('dateOfBirth') && !dateOfBirth) {
        return `${f('dateOfBirth').label} নির্বাচন করা বাধ্যতামূলক।`;
      }
      const normalizedMobile = normalizeBdMobile(mobile);
      if (!normalizedMobile) {
        return 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।';
      }
      if (isVis('altMobile')) {
        if (isReq('altMobile') && !altMobile.trim()) {
          return `${f('altMobile').label} পূরণ করা বাধ্যতামূলক।`;
        }
        if (altMobile.trim() && !normalizeBdMobile(altMobile)) {
          return 'বিকল্প মোবাইল নম্বরটি সঠিক বাংলাদেশি নম্বর হতে হবে (অথবা খালি রাখুন)।';
        }
      }
      if (isReq('email') && (!email.trim() || !email.includes('@'))) {
        return `সঠিক ${f('email').label} প্রদান করুন।`;
      }
      if (isReq('upazila') && upazila.trim().length < 2) {
        return `${f('upazila').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('district') && district.trim().length < 2) {
        return `${f('district').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('nidOrBirthReg') && nidOrBirthReg.trim().length < 5) {
        return `${f('nidOrBirthReg').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('presentAddress') && presentAddress.trim().length < 2) {
        return `${f('presentAddress').label} সম্পূর্ণভাবে লিখুন।`;
      }
      const finalPermanent = sameAddress && isVis('presentAddress')
        ? presentAddress.trim()
        : permanentAddress.trim();
      if (isReq('permanentAddress') && finalPermanent.length < 2) {
        return `${f('permanentAddress').label} সম্পূর্ণভাবে লিখুন।`;
      }
    }

    if (secId === 'education') {
      if (isReq('qualifications') && qualifications.length === 0) {
        return 'কমপক্ষে একটি শিক্ষাগত যোগ্যতা নির্বাচন করুন।';
      }
      if (isReq('latestEducation') && !latestEducation.trim()) {
        return `${f('latestEducation').label} নির্বাচন করুন।`;
      }
      if (isReq('institutionName') && institutionName.trim().length < 2) {
        return `${f('institutionName').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isVis('passingYear')) {
        const cleanYear = toEnDigits(passingYear).replace(/\D/g, '');
        if (isReq('passingYear') && cleanYear.length !== 4) {
          return 'সঠিক ৪ ডিজিটের পাসের সাল লিখুন (যেমন: 2023)।';
        }
        if (
          cleanYear.length > 0 &&
          (cleanYear.length !== 4 || Number(cleanYear) < 1970 || Number(cleanYear) > 2035)
        ) {
          return 'সঠিক ৪ ডিজিটের পাসের সাল লিখুন (যেমন: 2023)।';
        }
      }
      if (isReq('groupOrDept') && !groupOrDept.trim()) {
        return `${f('groupOrDept').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('gpa') && !gpa.trim()) {
        return `${f('gpa').label} পূরণ করা বাধ্যতামূলক।`;
      }
    }

    if (secId === 'additional') {
      if (isReq('motivation') && motivation.trim().length < 2) {
        return `${f('motivation').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('aboutSelf') && aboutSelf.trim().length < 2) {
        return `${f('aboutSelf').label} পূরণ করা বাধ্যতামূলক।`;
      }
      if (isReq('specialSkills') && specialSkills.trim().length < 1) {
        return `${f('specialSkills').label} পূরণ করা বাধ্যতামূলক।`;
      }
    }

    // Validate visible required custom fields in this section
    for (const cf of customFieldsBySection[secId]) {
      if (cf.required && !(customValues[cf.id] || '').trim()) {
        return `"${cf.label}" ঘরটি পূরণ করা বাধ্যতামূলক।`;
      }
    }

    return null;
  };

  const handleNextStep = () => {
    setFormError('');
    setPreviewSuccessMsg('');
    const currentSec = visibleSections[safeStepIdx];
    const err = validateSection(currentSec);
    if (err) {
      setFormError(err);
      return;
    }
    setStepIdx(Math.min(visibleSections.length - 1, safeStepIdx + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setPreviewSuccessMsg('');

    for (const secId of visibleSections) {
      const err = validateSection(secId);
      if (err) {
        setFormError(err);
        if (design.layoutStyle === 'stepped') {
          setStepIdx(visibleSections.indexOf(secId));
        }
        return;
      }
    }

    if (!declarationAccepted) {
      setFormError('আবেদন জমা দিতে হলে বাধ্যতামূলক ঘোষণায় টিক চিহ্ন দিতে হবে।');
      return;
    }

    if (isPreview) {
      setPreviewSuccessMsg(
        'প্রিভিউ যাচাই সফল! সকল বাধ্যতামূলক ফিল্ড ও নিয়ম সঠিকভাবে কাজ করছে। (প্রিভিউ মোডে ডেটাবেসে কোনো রেকর্ড সেভ হয়নি।)'
      );
      return;
    }

    if (!user) return;
    const normalizedMobile = normalizeBdMobile(mobile);
    if (!normalizedMobile) {
      setFormError('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }

    if (!user.emailVerified) {
      setFormError(
        'আপনার অ্যাকাউন্টের ই-মেইল ঠিকানা এখনো যাচাইকৃত (verified) নয়। অনুগ্রহ করে লগআউট করে Google অ্যাকাউন্ট দিয়ে পুনরায় লগইন করুন।'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSubmitting(true);
    const applicantId = generateApplicantId();

    const finalPermanent =
      isVis('permanentAddress')
        ? sameAddress && isVis('presentAddress')
          ? presentAddress.trim()
          : permanentAddress.trim()
        : '';

    const cleanYear = isVis('passingYear')
      ? toEnDigits(passingYear).replace(/\D/g, '').slice(0, 4)
      : '';

    // Only keep answers for visible skill/commitment rows so hidden rows never award phantom points
    const submittedSkills = {} as ApplicantSkillsMap;
    SKILL_QUESTIONS.forEach((sq) => {
      if (isVis(`skill_${sq.key}` as BuiltInFieldKey)) {
        submittedSkills[sq.key] = skills[sq.key] || 'না';
      }
    });

    const submittedCommitment = {} as ApplicantCommitmentMap;
    COMMITMENT_QUESTIONS.forEach((cq) => {
      if (isVis(`commit_${cq.key}` as BuiltInFieldKey)) {
        submittedCommitment[cq.key] = commitment[cq.key] || 'হ্যাঁ';
      }
    });

    const visibleCommitVals = Object.values(submittedCommitment);
    const allCommitmentsYes =
      visibleCommitVals.length > 0 && visibleCommitVals.every((v) => v === 'হ্যাঁ');

    const sanitizedCustom: Record<string, string> = {};
    let customCount = 0;
    cfg.customFields.forEach((cf) => {
      if (customCount >= 30) return;
      if (cf.visible && isSecVisible(cf.section)) {
        const val = (customValues[cf.id] || '').trim().slice(0, 1000);
        if (val) {
          sanitizedCustom[cf.id] = val;
          customCount += 1;
        }
      }
    });

    const allowedQuals = new Set<string>(QUALIFICATION_OPTIONS);
    const safeQualifications = isVis('qualifications')
      ? qualifications.filter((q) => allowedQuals.has(q)).slice(0, 10)
      : [];
    const safeGender: GenderOption | '' =
      isVis('gender') && (gender === 'পুরুষ' || gender === 'নারী' || gender === 'অন্যান্য')
        ? gender
        : '';
    const toSafeYesNo = (visible: boolean, val: YesNoOption): YesNoOption | '' =>
      visible && (val === 'হ্যাঁ' || val === 'না') ? val : '';
    const cleanMobileText = mobile.trim().slice(0, 20);

    const applicantPayload = {
      applicantId,
      ownerUid: user.uid,
      ownerEmail: (user.email || '').slice(0, 160),
      fullName: fullName.trim().slice(0, 160),
      fatherName: isVis('fatherName') ? fatherName.trim().slice(0, 160) : '',
      motherName: isVis('motherName') ? motherName.trim().slice(0, 160) : '',
      dateOfBirth: isVis('dateOfBirth') ? dateOfBirth.slice(0, 20) : '',
      gender: safeGender,
      mobile: cleanMobileText.length >= 10 ? cleanMobileText : normalizedMobile,
      normalizedMobile,
      altMobile: isVis('altMobile') ? altMobile.trim().slice(0, 20) : '',
      email: isVis('email') ? email.trim().slice(0, 160) : '',
      presentAddress: isVis('presentAddress') ? presentAddress.trim().slice(0, 500) : '',
      permanentAddress: finalPermanent.slice(0, 500),
      upazila: isVis('upazila') ? upazila.trim().slice(0, 100) : '',
      district: isVis('district') ? district.trim().slice(0, 100) : '',
      nidOrBirthReg: isVis('nidOrBirthReg')
        ? toEnDigits(nidOrBirthReg).trim().slice(0, 40)
        : '',
      hasPhoto: Boolean(isVis('photo') && photoDataUrl),
      qualifications: safeQualifications,
      latestEducation: isVis('latestEducation') ? latestEducation.trim().slice(0, 100) : '',
      institutionName: isVis('institutionName') ? institutionName.trim().slice(0, 200) : '',
      passingYear: cleanYear,
      groupOrDept: isVis('groupOrDept') ? groupOrDept.trim().slice(0, 120) : '',
      gpa: isVis('gpa') ? gpa.trim().slice(0, 20) : '',
      deviceOwnership: isVis('deviceOwnership') ? deviceOwnership.slice(0, 60) : '',
      regularComputerUse: toSafeYesNo(isVis('regularComputerUse'), regularComputerUse),
      computerExperience: isVis('computerExperience') ? computerExperience.slice(0, 60) : '',
      banglaTyping: toSafeYesNo(isVis('banglaTyping'), banglaTyping),
      englishTyping: toSafeYesNo(isVis('englishTyping'), englishTyping),
      englishTypingSpeed: isVis('englishTypingSpeed') ? englishTypingSpeed.slice(0, 60) : '',
      skills: submittedSkills,
      commitment: submittedCommitment,
      allCommitmentsYes,
      motivation: isVis('motivation') ? motivation.trim().slice(0, 2000) : '',
      aboutSelf: isVis('aboutSelf') ? aboutSelf.trim().slice(0, 1500) : '',
      specialSkills: isVis('specialSkills') ? specialSkills.trim().slice(0, 1000) : '',
      customFields: sanitizedCustom,
      formId: (formId || 'default').slice(0, 80),
      formTitle: (formTitle || design.formTitle || 'মূল নিবন্ধন ফরম').slice(0, 200),
      declarationAccepted: true,
      status: 'pending' as const,
      adminNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'mobileLocks', normalizedMobile), {
        normalizedMobile,
        applicantId,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'applicants', applicantId), applicantPayload);
      await batch.commit();

      if (isVis('photo') && photoDataUrl) {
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
      const errCode = getFirebaseErrorCode(err);
      console.error('Applicant registration submit failed:', { code: errCode, err });

      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
        setFormError('ডাটাবেস কোটা পূর্ণ হয়েছে। অনুগ্রহ করে পরে চেষ্টা করুন।');
      } else if (isPermissionDeniedError(err)) {
        let ownExistingId = '';
        try {
          const lockSnap = await getDoc(doc(db, 'mobileLocks', normalizedMobile));
          if (lockSnap.exists()) {
            const lockData = lockSnap.data() as { applicantId?: string };
            ownExistingId = lockData.applicantId || '';
          }
        } catch {
          // Lock belongs to another user or read denied
        }

        if (ownExistingId) {
          setFormError(
            `এই মোবাইল নম্বর (${normalizedMobile}) দিয়ে আপনার অ্যাকাউন্ট থেকে ইতিমধ্যেই একটি আবেদন জমা দেওয়া আছে (আবেদন আইডি: ${ownExistingId})। একটি মোবাইল নম্বর দিয়ে কেবল একবারই আবেদন করা যাবে।`
          );
        } else {
          setFormError(
            'এই মোবাইল নম্বর দিয়ে ইতিমধ্যেই একটি আবেদন নিবন্ধিত আছে অথবা অ্যাকাউন্ট/ফরম তথ্যের অনুমতি যাচাই ব্যর্থ হয়েছে (কোড: permission-denied)। নতুন মোবাইল নম্বর ব্যবহার করুন অথবা পুনরায় Google দিয়ে লগইন করে চেষ্টা করুন।'
          );
        }
      } else if (errCode === 'unauthenticated') {
        setFormError('আপনার লগইন সেশনের মেয়াদ শেষ হয়ে গেছে। পুনরায় Google দিয়ে লগইন করে আবেদন জমা দিন।');
      } else if (errCode === 'invalid-argument') {
        setFormError('ফরমের কোনো একটি ঘরের তথ্য বৈধ ফরম্যাটে নেই (কোড: invalid-argument)। তথ্যগুলো যাচাই করে আবার চেষ্টা করুন।');
      } else if (errCode === 'unavailable' || errCode === 'deadline-exceeded') {
        setFormError(`ডাটাবেস সার্ভারে সাময়িক সংযোগ সমস্যা হয়েছে (${errCode})। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।`);
      } else {
        setFormError(
          `আবেদন জমা দেওয়া যায়নি${errCode ? ` (কোড: ${errCode})` : ''}। অনুগ্রহ করে পেজ রিফ্রেশ করে আবার চেষ্টা করুন।`
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  const cardSurface =
    design.cardStyle === 'elevated'
      ? 'bg-white border border-slate-200/80 shadow-md rounded-xl'
      : design.cardStyle === 'flat'
        ? 'bg-slate-50/70 border border-slate-200 rounded-lg'
        : 'bg-white border border-slate-200 rounded-xl';

  const padCls = design.spacing === 'compact' ? 'p-4 sm:p-5 space-y-3.5' : 'p-6 sm:p-8 space-y-5';
  const gridCls =
    design.columns === 1
      ? 'grid grid-cols-1 gap-4'
      : design.spacing === 'compact'
        ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
        : 'grid grid-cols-1 md:grid-cols-2 gap-4';
  const span2Cls = design.columns === 2 ? 'md:col-span-2' : '';

  const inputCls = `w-full rounded-lg border border-slate-300 bg-white px-3.5 ${
    design.spacing === 'compact' ? 'py-1.5' : 'py-2'
  } text-sm text-slate-900 placeholder:text-slate-400 ${theme.focusBorder} focus:outline-none transition-colors`;

  const logoSrc = isSafeImageSrc(settings.logoUrl) ? settings.logoUrl : EMBLEM_IMAGE_PATH;

  const renderLabel = (key: BuiltInFieldKey) => {
    const field = f(key);
    return (
      <>
        {field.label}
        {field.required && <span className="text-[#B91C1C] ml-0.5">*</span>}
      </>
    );
  };

  const renderCustomFields = (secId: FormSectionId) => {
    const list = customFieldsBySection[secId];
    if (list.length === 0) return null;
    return (
      <div className={`${gridCls} pt-2`}>
        {list.map((cf) => {
          const val = customValues[cf.id] || '';
          const setVal = (next: string) =>
            setCustomValues((prev) => ({ ...prev, [cf.id]: next }));
          const wrapCls = cf.colSpan === 2 || cf.type === 'textarea' ? span2Cls : '';
          return (
            <div key={cf.id} className={wrapCls}>
              <label className="block text-sm font-medium text-slate-800 mb-1">
                {cf.label}
                {cf.required && <span className="text-[#B91C1C] ml-0.5">*</span>}
              </label>
              {cf.type === 'text' && (
                <input
                  type="text"
                  required={cf.required}
                  maxLength={1000}
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  placeholder={cf.placeholder}
                  className={inputCls}
                />
              )}
              {cf.type === 'number' && (
                <input
                  type="number"
                  required={cf.required}
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  placeholder={cf.placeholder}
                  className={`${inputCls} tabular-nums`}
                />
              )}
              {cf.type === 'date' && (
                <input
                  type="date"
                  required={cf.required}
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  className={inputCls}
                />
              )}
              {cf.type === 'textarea' && (
                <textarea
                  rows={2}
                  required={cf.required}
                  maxLength={1000}
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  placeholder={cf.placeholder}
                  className={inputCls}
                />
              )}
              {cf.type === 'select' && (
                <select
                  required={cf.required}
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  className={inputCls}
                >
                  <option value="">নির্বাচন করুন...</option>
                  {cf.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}
              {(cf.type === 'radio' || cf.type === 'yes_no') && (
                <div className="flex flex-wrap gap-2.5 pt-1">
                  {(cf.type === 'yes_no' ? ['হ্যাঁ', 'না'] : cf.options).map((opt) => (
                    <label
                      key={opt}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
                        val === opt
                          ? `${theme.softBg} ${theme.activeBorder} ${theme.headingText}`
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`cf_${cf.id}`}
                        checked={val === opt}
                        onChange={() => setVal(opt)}
                        className={`w-4 h-4 ${theme.accentCheck}`}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              )}
              {cf.helpText && <p className="text-xs text-slate-500 mt-1">{cf.helpText}</p>}
            </div>
          );
        })}
      </div>
    );
  };

  const renderSectionHeading = (secId: FormSectionId, orderIndex: number) => {
    const sec = cfg.sections[secId];
    const numPrefix = design.showSectionNumbers
      ? `${toBnDigits(String(orderIndex + 1).padStart(2, '0'))}. `
      : '';
    return (
      <div className="pb-3 border-b border-slate-200">
        <h2 className={`text-lg font-bold ${theme.headingText}`}>
          {numPrefix}
          {sec.title}
        </h2>
        {sec.subtitle && <p className="text-xs text-slate-500 mt-0.5">{sec.subtitle}</p>}
      </div>
    );
  };

  const visibleSkillQuestions = SKILL_QUESTIONS.filter((sq) =>
    isVis(`skill_${sq.key}` as BuiltInFieldKey)
  );
  const visibleCommitQuestions = COMMITMENT_QUESTIONS.filter((cq) =>
    isVis(`commit_${cq.key}` as BuiltInFieldKey)
  );

  const renderSection = (secId: FormSectionId, orderIndex: number, isLastSection: boolean) => {
    if (secId === 'personal') {
      return (
        <section key={secId} className={`${cardSurface} ${padCls}`}>
          {renderSectionHeading(secId, orderIndex)}

          {isVis('photo') && (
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
                  {renderLabel('photo')}
                </label>
                {f('photo').helpText && (
                  <p className="text-xs text-slate-500 mb-2.5">{f('photo').helpText}</p>
                )}
                <div className="flex items-center gap-3">
                  <label
                    className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border rounded-lg cursor-pointer ${theme.subtleBtn}`}
                  >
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
          )}

          <div className={gridCls}>
            <Field label={renderLabel('fullName')} helpText={f('fullName').helpText}>
              <input
                type="text"
                required
                maxLength={160}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={f('fullName').placeholder}
                className={inputCls}
              />
            </Field>

            {isVis('fatherName') && (
              <Field label={renderLabel('fatherName')} helpText={f('fatherName').helpText}>
                <input
                  type="text"
                  required={isReq('fatherName')}
                  maxLength={160}
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  placeholder={f('fatherName').placeholder}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('motherName') && (
              <Field label={renderLabel('motherName')} helpText={f('motherName').helpText}>
                <input
                  type="text"
                  required={isReq('motherName')}
                  maxLength={160}
                  value={motherName}
                  onChange={(e) => setMotherName(e.target.value)}
                  placeholder={f('motherName').placeholder}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('dateOfBirth') && (
              <Field label={renderLabel('dateOfBirth')} helpText={f('dateOfBirth').helpText}>
                <input
                  type="date"
                  required={isReq('dateOfBirth')}
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('gender') && (
              <Field label={renderLabel('gender')} helpText={f('gender').helpText}>
                <select
                  required={isReq('gender')}
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderOption)}
                  className={inputCls}
                >
                  <option value="পুরুষ">পুরুষ</option>
                  <option value="নারী">নারী</option>
                  <option value="অন্যান্য">অন্যান্য</option>
                </select>
              </Field>
            )}

            <Field label={renderLabel('mobile')} helpText={f('mobile').helpText}>
              <input
                type="tel"
                required
                maxLength={18}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder={f('mobile').placeholder || '017XXXXXXXX'}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>

            {isVis('altMobile') && (
              <Field label={renderLabel('altMobile')} helpText={f('altMobile').helpText}>
                <input
                  type="tel"
                  required={isReq('altMobile')}
                  maxLength={18}
                  value={altMobile}
                  onChange={(e) => setAltMobile(e.target.value)}
                  placeholder={f('altMobile').placeholder}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            )}

            {isVis('email') && (
              <Field label={renderLabel('email')} helpText={f('email').helpText}>
                <input
                  type="email"
                  required={isReq('email')}
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={f('email').placeholder}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('upazila') && (
              <Field label={renderLabel('upazila')} helpText={f('upazila').helpText}>
                <input
                  type="text"
                  required={isReq('upazila')}
                  maxLength={100}
                  value={upazila}
                  onChange={(e) => setUpazila(e.target.value)}
                  placeholder={f('upazila').placeholder}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('district') && (
              <Field label={renderLabel('district')} helpText={f('district').helpText}>
                <input
                  type="text"
                  required={isReq('district')}
                  maxLength={100}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  placeholder={f('district').placeholder}
                  className={inputCls}
                />
              </Field>
            )}

            {isVis('nidOrBirthReg') && (
              <div className={span2Cls}>
                <Field label={renderLabel('nidOrBirthReg')} helpText={f('nidOrBirthReg').helpText}>
                  <input
                    type="text"
                    required={isReq('nidOrBirthReg')}
                    maxLength={40}
                    value={nidOrBirthReg}
                    onChange={(e) => setNidOrBirthReg(e.target.value)}
                    placeholder={f('nidOrBirthReg').placeholder}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </Field>
              </div>
            )}

            {isVis('presentAddress') && (
              <div className={span2Cls}>
                <Field
                  label={renderLabel('presentAddress')}
                  helpText={f('presentAddress').helpText}
                >
                  <textarea
                    required={isReq('presentAddress')}
                    rows={2}
                    maxLength={500}
                    value={presentAddress}
                    onChange={(e) => {
                      setPresentAddress(e.target.value);
                      if (sameAddress) setPermanentAddress(e.target.value);
                    }}
                    placeholder={f('presentAddress').placeholder}
                    className={inputCls}
                  />
                </Field>
              </div>
            )}

            {isVis('permanentAddress') && (
              <div className={span2Cls}>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-sm font-medium text-slate-800">
                    {renderLabel('permanentAddress')}
                  </label>
                  {isVis('presentAddress') && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sameAddress}
                        onChange={(e) => {
                          setSameAddress(e.target.checked);
                          if (e.target.checked) setPermanentAddress(presentAddress);
                        }}
                        className={`rounded border-slate-300 ${theme.accentCheck}`}
                      />
                      বর্তমান ঠিকানার অনুরূপ
                    </label>
                  )}
                </div>
                <textarea
                  required={isReq('permanentAddress')}
                  rows={2}
                  maxLength={500}
                  disabled={sameAddress && isVis('presentAddress')}
                  value={sameAddress && isVis('presentAddress') ? presentAddress : permanentAddress}
                  onChange={(e) => setPermanentAddress(e.target.value)}
                  placeholder={f('permanentAddress').placeholder}
                  className={`${inputCls} disabled:bg-slate-50`}
                />
              </div>
            )}
          </div>

          {renderCustomFields('personal')}
          {isLastSection && renderDeclarationAndActions()}
        </section>
      );
    }

    if (secId === 'education') {
      return (
        <section key={secId} className={`${cardSurface} ${padCls}`}>
          {renderSectionHeading(secId, orderIndex)}

          {isVis('qualifications') && (
            <div>
              <label className="block text-sm font-medium text-slate-800 mb-2">
                {renderLabel('qualifications')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                {QUALIFICATION_OPTIONS.map((q) => {
                  const checked = qualifications.includes(q);
                  return (
                    <label
                      key={q}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        checked
                          ? `${theme.softBg} ${theme.activeBorder} ${theme.headingText}`
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleQualification(q)}
                        className={`rounded border-slate-300 ${theme.accentCheck}`}
                      />
                      <span>{q}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className={gridCls}>
            {isVis('latestEducation') && (
              <Field label={renderLabel('latestEducation')}>
                <select
                  required={isReq('latestEducation')}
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
            )}
            {isVis('institutionName') && (
              <Field label={renderLabel('institutionName')}>
                <input
                  type="text"
                  required={isReq('institutionName')}
                  maxLength={200}
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  placeholder={f('institutionName').placeholder}
                  className={inputCls}
                />
              </Field>
            )}
            {isVis('passingYear') && (
              <Field label={renderLabel('passingYear')}>
                <input
                  type="text"
                  required={isReq('passingYear')}
                  maxLength={4}
                  value={passingYear}
                  onChange={(e) => setPassingYear(e.target.value)}
                  placeholder={f('passingYear').placeholder}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            )}
            {isVis('groupOrDept') && (
              <Field label={renderLabel('groupOrDept')}>
                <input
                  type="text"
                  required={isReq('groupOrDept')}
                  maxLength={120}
                  value={groupOrDept}
                  onChange={(e) => setGroupOrDept(e.target.value)}
                  placeholder={f('groupOrDept').placeholder}
                  className={inputCls}
                />
              </Field>
            )}
            {isVis('gpa') && (
              <Field label={renderLabel('gpa')}>
                <input
                  type="text"
                  required={isReq('gpa')}
                  maxLength={20}
                  value={gpa}
                  onChange={(e) => setGpa(e.target.value)}
                  placeholder={f('gpa').placeholder}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            )}
          </div>

          {renderCustomFields('education')}
          {isLastSection && renderDeclarationAndActions()}
        </section>
      );
    }

    if (secId === 'skills') {
      const hasCoreSkill =
        isVis('deviceOwnership') ||
        isVis('regularComputerUse') ||
        isVis('computerExperience') ||
        isVis('banglaTyping') ||
        isVis('englishTyping') ||
        isVis('englishTypingSpeed');

      return (
        <section key={secId} className={`${cardSurface} ${padCls}`}>
          {renderSectionHeading(secId, orderIndex)}

          {hasCoreSkill && (
            <div className={gridCls}>
              {isVis('deviceOwnership') && (
                <Field label={renderLabel('deviceOwnership')}>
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
              )}

              {isVis('regularComputerUse') && (
                <Field label={renderLabel('regularComputerUse')}>
                  <div className="flex gap-3 pt-1">
                    {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                      <RadioChoice
                        key={opt}
                        name="regularComputerUse"
                        label={opt}
                        checked={regularComputerUse === opt}
                        onChange={() => setRegularComputerUse(opt)}
                        theme={theme}
                      />
                    ))}
                  </div>
                </Field>
              )}

              {isVis('computerExperience') && (
                <Field label={renderLabel('computerExperience')}>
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
              )}

              {isVis('banglaTyping') && (
                <Field label={renderLabel('banglaTyping')}>
                  <div className="flex gap-3 pt-1">
                    {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                      <RadioChoice
                        key={opt}
                        name="banglaTyping"
                        label={opt}
                        checked={banglaTyping === opt}
                        onChange={() => setBanglaTyping(opt)}
                        theme={theme}
                      />
                    ))}
                  </div>
                </Field>
              )}

              {isVis('englishTyping') && (
                <Field label={renderLabel('englishTyping')}>
                  <div className="flex gap-3 pt-1">
                    {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                      <RadioChoice
                        key={opt}
                        name="englishTyping"
                        label={opt}
                        checked={englishTyping === opt}
                        onChange={() => setEnglishTyping(opt)}
                        theme={theme}
                      />
                    ))}
                  </div>
                </Field>
              )}

              {isVis('englishTypingSpeed') && (
                <Field label={renderLabel('englishTypingSpeed')}>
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
              )}
            </div>
          )}

          {visibleSkillQuestions.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-semibold">দক্ষতা বিষয়ক প্রশ্ন</th>
                    <th className="text-center py-2.5 px-3 font-semibold w-20">হ্যাঁ</th>
                    <th className="text-center py-2.5 px-3 font-semibold w-24">মোটামুটি</th>
                    <th className="text-center py-2.5 px-3 font-semibold w-20">না</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleSkillQuestions.map((q, idx) => {
                    const fKey = `skill_${q.key}` as BuiltInFieldKey;
                    const customLabel = cfg.fields[fKey]?.label || q.label;
                    return (
                      <tr key={q.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-slate-800">
                          <span className="text-slate-400 mr-1.5 tabular-nums">
                            {toBnDigits(idx + 1)}.
                          </span>
                          {customLabel}
                          {cfg.fields[fKey]?.required && (
                            <span className="text-[#B91C1C] ml-0.5">*</span>
                          )}
                        </td>
                        {(['হ্যাঁ', 'মোটামুটি', 'না'] as TriSkillOption[]).map((val) => (
                          <td key={val} className="text-center py-2.5 px-3">
                            <input
                              type="radio"
                              name={`skill_${q.key}`}
                              checked={skills[q.key] === val}
                              onChange={() => setSkills((prev) => ({ ...prev, [q.key]: val }))}
                              className={`w-4 h-4 cursor-pointer ${theme.accentCheck}`}
                              aria-label={`${customLabel} - ${val}`}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {renderCustomFields('skills')}
          {isLastSection && renderDeclarationAndActions()}
        </section>
      );
    }

    if (secId === 'commitment') {
      return (
        <section key={secId} className={`${cardSurface} ${padCls}`}>
          {renderSectionHeading(secId, orderIndex)}

          {visibleCommitQuestions.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-semibold">অঙ্গীকার বিষয়ক প্রশ্ন</th>
                    <th className="text-center py-2.5 px-3 font-semibold w-20">হ্যাঁ</th>
                    <th className="text-center py-2.5 px-3 font-semibold w-20">না</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleCommitQuestions.map((q, idx) => {
                    const fKey = `commit_${q.key}` as BuiltInFieldKey;
                    const customLabel = cfg.fields[fKey]?.label || q.label;
                    return (
                      <tr key={q.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-slate-800">
                          <span className="text-slate-400 mr-1.5 tabular-nums">
                            {toBnDigits(idx + 1)}.
                          </span>
                          {customLabel}
                          {cfg.fields[fKey]?.required && (
                            <span className="text-[#B91C1C] ml-0.5">*</span>
                          )}
                        </td>
                        {(['হ্যাঁ', 'না'] as YesNoOption[]).map((val) => (
                          <td key={val} className="text-center py-2.5 px-3">
                            <input
                              type="radio"
                              name={`commit_${q.key}`}
                              checked={commitment[q.key] === val}
                              onChange={() => setCommitment((prev) => ({ ...prev, [q.key]: val }))}
                              className={`w-4 h-4 cursor-pointer ${theme.accentCheck}`}
                              aria-label={`${customLabel} - ${val}`}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {renderCustomFields('commitment')}
          {isLastSection && renderDeclarationAndActions()}
        </section>
      );
    }

    // additional
    return (
      <section key={secId} className={`${cardSurface} ${padCls}`}>
        {renderSectionHeading(secId, orderIndex)}

        {isVis('motivation') && (
          <Field label={renderLabel('motivation')}>
            <textarea
              rows={3}
              required={isReq('motivation')}
              maxLength={2000}
              value={motivation}
              onChange={(e) => setMotivation(e.target.value)}
              placeholder={f('motivation').placeholder}
              className={inputCls}
            />
          </Field>
        )}
        {isVis('aboutSelf') && (
          <Field label={renderLabel('aboutSelf')}>
            <textarea
              rows={2}
              required={isReq('aboutSelf')}
              maxLength={1500}
              value={aboutSelf}
              onChange={(e) => setAboutSelf(e.target.value)}
              placeholder={f('aboutSelf').placeholder}
              className={inputCls}
            />
          </Field>
        )}
        {isVis('specialSkills') && (
          <Field label={renderLabel('specialSkills')}>
            <input
              type="text"
              required={isReq('specialSkills')}
              maxLength={1000}
              value={specialSkills}
              onChange={(e) => setSpecialSkills(e.target.value)}
              placeholder={f('specialSkills').placeholder}
              className={inputCls}
            />
          </Field>
        )}

        {renderCustomFields('additional')}
        {isLastSection && renderDeclarationAndActions()}
      </section>
    );
  };

  const renderDeclarationAndActions = () => (
    <>
      <div className="pt-3 border-t border-slate-200">
        <label
          className={`flex items-start gap-3 p-4 rounded-lg border border-slate-200 cursor-pointer ${theme.softBg}`}
        >
          <input
            type="checkbox"
            required
            checked={declarationAccepted}
            onChange={(e) => setDeclarationAccepted(e.target.checked)}
            className={`mt-1 w-4 h-4 rounded border-slate-400 shrink-0 ${theme.accentCheck}`}
          />
          <span className="text-sm font-medium text-slate-900 leading-relaxed">
            &ldquo;{design.declarationText}&rdquo; <span className="text-[#B91C1C]">*</span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
        <div>
          {design.layoutStyle === 'stepped' && safeStepIdx > 0 && (
            <button
              type="button"
              onClick={() => {
                setFormError('');
                setStepIdx(safeStepIdx - 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
              পূর্ববর্তী ধাপ
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          {onCancel && !isPreview && (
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
            className={`px-7 py-2.5 text-sm font-semibold text-white rounded-lg transition-colors disabled:opacity-60 ${theme.primaryBg} ${theme.primaryBgHover}`}
          >
            {submitting
              ? 'আবেদন জমা হচ্ছে...'
              : isPreview
                ? `${design.submitButtonText} (যাচাই করুন)`
                : design.submitButtonText}
          </button>
        </div>
      </div>
    </>
  );

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl mx-auto space-y-5 pb-12" noValidate={isPreview}>
      {/* Dynamic Header */}
      {design.headerStyle === 'banner' ? (
        <div className={`${theme.bannerBg} text-white rounded-xl p-6 sm:p-8`}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              {design.showLogo && (
                <img
                  src={logoSrc}
                  alt="দাপ্তরিক লোগো"
                  className="w-14 h-14 rounded-full border-2 border-white/30 bg-white object-cover shrink-0"
                />
              )}
              <div>
                <p className="text-xs font-medium text-white/80">
                  {settings.officeName} · {settings.location}
                </p>
                <h1 className="text-2xl font-bold mt-1">{design.formTitle}</h1>
                <p className="text-sm text-white/85 mt-1">{design.formSubtitle}</p>
              </div>
            </div>
            {onCancel && !isPreview && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white border border-white/30 rounded-lg hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                ফিরে যান
              </button>
            )}
          </div>
        </div>
      ) : design.headerStyle === 'centered' ? (
        <div className={`${cardSurface} p-6 sm:p-8 text-center relative`}>
          {onCancel && !isPreview && (
            <button
              type="button"
              onClick={onCancel}
              className="sm:absolute sm:top-5 sm:right-5 mb-3 sm:mb-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              ফিরে যান
            </button>
          )}
          {design.showLogo && (
            <img
              src={logoSrc}
              alt="দাপ্তরিক লোগো"
              className="w-16 h-16 rounded-full border border-slate-200 object-cover mx-auto mb-3"
            />
          )}
          <p className="text-xs font-medium text-slate-500">
            {settings.organizationName} · {settings.officeName}
          </p>
          <p className="text-xs text-slate-500">{settings.location}</p>
          <h1 className={`text-2xl font-bold mt-2 ${theme.headingText}`}>{design.formTitle}</h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl mx-auto">{design.formSubtitle}</p>
        </div>
      ) : (
        <div className={`${cardSurface} p-6 sm:p-8`}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              {design.showLogo && (
                <img
                  src={logoSrc}
                  alt="দাপ্তরিক লোগো"
                  className="w-14 h-14 rounded-full border border-slate-200 object-cover shrink-0"
                />
              )}
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {settings.officeName} · {settings.location}
                </p>
                <h1 className={`text-2xl font-bold mt-1 ${theme.headingText}`}>
                  {design.formTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{design.formSubtitle}</p>
              </div>
            </div>
            {onCancel && !isPreview && (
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
      )}

      {/* Stepped Wizard Indicator */}
      {design.layoutStyle === 'stepped' && visibleSections.length > 1 && (
        <div className={`${cardSurface} p-4`}>
          <div className="flex items-center justify-between text-xs text-slate-600 mb-2.5">
            <span className="font-semibold">
              ধাপ {toBnDigits(safeStepIdx + 1)} / {toBnDigits(visibleSections.length)}:{' '}
              {cfg.sections[visibleSections[safeStepIdx]]?.title}
            </span>
            <span className="tabular-nums font-medium">
              {toBnDigits(Math.round(((safeStepIdx + 1) / visibleSections.length) * 100))}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mb-3">
            <div
              className={`h-full transition-all duration-300 ${theme.progressFill}`}
              style={{ width: `${((safeStepIdx + 1) / visibleSections.length) * 100}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleSections.map((secId, idx) => {
              const isCurrent = idx === safeStepIdx;
              const isDone = idx < safeStepIdx;
              return (
                <button
                  key={secId}
                  type="button"
                  onClick={() => {
                    if (idx <= safeStepIdx || isPreview) {
                      setFormError('');
                      setStepIdx(idx);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    isCurrent
                      ? theme.stepActive
                      : isDone
                        ? theme.stepDone
                        : 'bg-white text-slate-500 border-slate-200'
                  }`}
                >
                  {isDone ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <span className="tabular-nums">{toBnDigits(idx + 1)}.</span>
                  )}
                  <span className="truncate max-w-[140px]">{cfg.sections[secId]?.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {formError && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl p-4 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {previewSuccessMsg && (
        <div className="bg-[#ECFDF3] border border-[#BBF7D0] text-[#14532D] rounded-xl p-4 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#15803D]" />
          <span>{previewSuccessMsg}</span>
        </div>
      )}

      {design.layoutStyle === 'stepped' ? (
        <>
          {visibleSections[safeStepIdx] &&
            renderSection(
              visibleSections[safeStepIdx],
              safeStepIdx,
              safeStepIdx === visibleSections.length - 1
            )}

          {safeStepIdx < visibleSections.length - 1 && (
            <div className="flex items-center justify-between gap-3">
              <div>
                {safeStepIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormError('');
                      setStepIdx(safeStepIdx - 1);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    পূর্ববর্তী ধাপ
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={handleNextStep}
                className={`inline-flex items-center gap-1.5 px-6 py-2.5 text-sm font-semibold text-white rounded-lg transition-colors ${theme.primaryBg} ${theme.primaryBgHover}`}
              >
                পরবর্তী ধাপ
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      ) : (
        visibleSections.map((secId, idx) =>
          renderSection(secId, idx, idx === visibleSections.length - 1)
        )
      )}
    </form>
  );
}

function Field({
  label,
  helpText,
  children,
}: {
  label: React.ReactNode;
  helpText?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-800 mb-1">{label}</label>
      {children}
      {helpText && <p className="text-xs text-slate-500 mt-1">{helpText}</p>}
    </div>
  );
}

function RadioChoice({
  name,
  label,
  checked,
  onChange,
  theme,
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: () => void;
  theme: (typeof FORM_THEME_PRESETS)[keyof typeof FORM_THEME_PRESETS];
}) {
  return (
    <label
      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
        checked
          ? `${theme.softBg} ${theme.activeBorder} ${theme.headingText}`
          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className={`w-4 h-4 ${theme.accentCheck}`}
      />
      <span>{label}</span>
    </label>
  );
}
