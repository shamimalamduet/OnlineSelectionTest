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
  type BuiltInFieldConfig,
  type BuiltInFieldKey,
  type CalculatedApplicantScore,
  type CustomFieldDef,
  type FormSectionConfig,
  type FormSectionId,
  type FormThemePreset,
  type RegistrationFormConfig,
  type RegistrationScoringConfig,
  type ScoreBreakdownItem,
  type TriSkillOption,
  type YesNoOption,
} from '../types';

export interface ThemePaletteClasses {
  id: FormThemePreset;
  name: string;
  swatchHex: string;
  headingText: string;
  primaryBg: string;
  primaryBgHover: string;
  bannerBg: string;
  softBg: string;
  activeBorder: string;
  focusBorder: string;
  accentCheck: string;
  progressFill: string;
  stepActive: string;
  stepDone: string;
  subtleBtn: string;
}

export const FORM_THEME_PRESETS: Record<FormThemePreset, ThemePaletteClasses> = {
  navy: {
    id: 'navy',
    name: 'সরকারি নেভি',
    swatchHex: '#0F294A',
    headingText: 'text-[#0F294A]',
    primaryBg: 'bg-[#0F294A]',
    primaryBgHover: 'hover:bg-[#173B66]',
    bannerBg: 'bg-[#0F294A]',
    softBg: 'bg-[#F2F6FA]',
    activeBorder: 'border-[#0F294A]',
    focusBorder: 'focus:border-[#0F294A]',
    accentCheck: 'accent-[#0F294A]',
    progressFill: 'bg-[#0F294A]',
    stepActive: 'bg-[#0F294A] text-white border-[#0F294A]',
    stepDone: 'bg-[#ECFDF3] text-[#15803D] border-[#86EFAC]',
    subtleBtn: 'text-[#0F294A] bg-[#F2F6FA] border-slate-300 hover:bg-[#E7EEF6]',
  },
  emerald: {
    id: 'emerald',
    name: 'জাতীয় সবুজ',
    swatchHex: '#065F46',
    headingText: 'text-[#065F46]',
    primaryBg: 'bg-[#065F46]',
    primaryBgHover: 'hover:bg-[#047857]',
    bannerBg: 'bg-[#065F46]',
    softBg: 'bg-[#ECFDF5]',
    activeBorder: 'border-[#065F46]',
    focusBorder: 'focus:border-[#065F46]',
    accentCheck: 'accent-[#065F46]',
    progressFill: 'bg-[#065F46]',
    stepActive: 'bg-[#065F46] text-white border-[#065F46]',
    stepDone: 'bg-[#ECFDF5] text-[#047857] border-[#6EE7B7]',
    subtleBtn: 'text-[#065F46] bg-[#ECFDF5] border-emerald-200 hover:bg-emerald-100',
  },
  teal: {
    id: 'teal',
    name: 'আধুনিক টিল',
    swatchHex: '#0F766E',
    headingText: 'text-[#0F766E]',
    primaryBg: 'bg-[#0F766E]',
    primaryBgHover: 'hover:bg-[#115E59]',
    bannerBg: 'bg-[#0F766E]',
    softBg: 'bg-[#F0FDFA]',
    activeBorder: 'border-[#0F766E]',
    focusBorder: 'focus:border-[#0F766E]',
    accentCheck: 'accent-[#0F766E]',
    progressFill: 'bg-[#0F766E]',
    stepActive: 'bg-[#0F766E] text-white border-[#0F766E]',
    stepDone: 'bg-[#F0FDFA] text-[#0F766E] border-[#5EEAD4]',
    subtleBtn: 'text-[#0F766E] bg-[#F0FDFA] border-teal-200 hover:bg-teal-100',
  },
  slate: {
    id: 'slate',
    name: 'ক্লাসিক স্লেট',
    swatchHex: '#1E293B',
    headingText: 'text-slate-900',
    primaryBg: 'bg-slate-800',
    primaryBgHover: 'hover:bg-slate-900',
    bannerBg: 'bg-slate-900',
    softBg: 'bg-slate-100',
    activeBorder: 'border-slate-800',
    focusBorder: 'focus:border-slate-800',
    accentCheck: 'accent-slate-800',
    progressFill: 'bg-slate-800',
    stepActive: 'bg-slate-900 text-white border-slate-900',
    stepDone: 'bg-[#ECFDF3] text-[#15803D] border-[#86EFAC]',
    subtleBtn: 'text-slate-800 bg-slate-100 border-slate-300 hover:bg-slate-200',
  },
  indigo: {
    id: 'indigo',
    name: 'রয়্যাল ইন্ডিগো',
    swatchHex: '#1E3A8A',
    headingText: 'text-[#1E3A8A]',
    primaryBg: 'bg-[#1E3A8A]',
    primaryBgHover: 'hover:bg-[#1E40AF]',
    bannerBg: 'bg-[#1E3A8A]',
    softBg: 'bg-[#EFF6FF]',
    activeBorder: 'border-[#1E3A8A]',
    focusBorder: 'focus:border-[#1E3A8A]',
    accentCheck: 'accent-[#1E3A8A]',
    progressFill: 'bg-[#1E3A8A]',
    stepActive: 'bg-[#1E3A8A] text-white border-[#1E3A8A]',
    stepDone: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]',
    subtleBtn: 'text-[#1E3A8A] bg-[#EFF6FF] border-blue-200 hover:bg-blue-100',
  },
  crimson: {
    id: 'crimson',
    name: 'দাপ্তরিক মেরুন',
    swatchHex: '#7F1D1D',
    headingText: 'text-[#7F1D1D]',
    primaryBg: 'bg-[#7F1D1D]',
    primaryBgHover: 'hover:bg-[#991B1B]',
    bannerBg: 'bg-[#7F1D1D]',
    softBg: 'bg-[#FEF2F2]',
    activeBorder: 'border-[#7F1D1D]',
    focusBorder: 'focus:border-[#7F1D1D]',
    accentCheck: 'accent-[#7F1D1D]',
    progressFill: 'bg-[#7F1D1D]',
    stepActive: 'bg-[#7F1D1D] text-white border-[#7F1D1D]',
    stepDone: 'bg-[#ECFDF3] text-[#15803D] border-[#86EFAC]',
    subtleBtn: 'text-[#7F1D1D] bg-[#FEF2F2] border-red-200 hover:bg-red-100',
  },
};

export const BUILT_IN_FIELD_ORDER: BuiltInFieldKey[] = [
  'photo',
  'fullName',
  'fatherName',
  'motherName',
  'dateOfBirth',
  'gender',
  'mobile',
  'altMobile',
  'email',
  'upazila',
  'district',
  'nidOrBirthReg',
  'presentAddress',
  'permanentAddress',
  'qualifications',
  'latestEducation',
  'institutionName',
  'passingYear',
  'groupOrDept',
  'gpa',
  'deviceOwnership',
  'regularComputerUse',
  'computerExperience',
  'banglaTyping',
  'englishTyping',
  'englishTypingSpeed',
  'skill_msWord',
  'skill_msExcel',
  'skill_sendEmail',
  'skill_internetBrowsing',
  'skill_googleDrive',
  'skill_priorOnlineTraining',
  'skill_priorFreelancing',
  'skill_knowMarketplaces',
  'skill_knowFreelancingFields',
  'commit_full30Days',
  'commit_punctualDaily',
  'commit_regularPractice',
  'commit_fourToSixHours',
  'commit_regularClassPledge',
  'commit_useOwnComputer',
  'commit_continueFreelancing',
  'motivation',
  'aboutSelf',
  'specialSkills',
];

const DEFAULT_SECTIONS: Record<FormSectionId, FormSectionConfig> = {
  personal: {
    id: 'personal',
    title: 'ব্যক্তিগত তথ্য',
    subtitle: 'জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন অনুযায়ী সঠিক তথ্য প্রদান করুন।',
    visible: true,
  },
  education: {
    id: 'education',
    title: 'শিক্ষাগত যোগ্যতা',
    subtitle: 'আপনি একাধিক অর্জিত শিক্ষাগত যোগ্যতা নির্বাচন করতে পারবেন।',
    visible: true,
  },
  skills: {
    id: 'skills',
    title: 'কম্পিউটার ও ফ্রিল্যান্সিং দক্ষতা মূল্যায়ন',
    subtitle: 'সঠিক ও বাস্তবসম্মত তথ্য প্রদান করুন।',
    visible: true,
  },
  commitment: {
    id: 'commitment',
    title: 'প্রশিক্ষণ অঙ্গীকার (Training Commitment)',
    subtitle: 'নিয়মিত উপস্থিতি ও অনুশীলনের বিষয়ে আপনার সম্মতি জানান।',
    visible: true,
  },
  additional: {
    id: 'additional',
    title: 'অতিরিক্ত তথ্য ও ঘোষণা',
    subtitle: 'প্রশিক্ষণে অংশগ্রহণের উদ্দেশ্য ও অন্যান্য প্রাসঙ্গিক তথ্য।',
    visible: true,
  },
};

const DEFAULT_FIELDS: Record<BuiltInFieldKey, BuiltInFieldConfig> = {
  photo: {
    key: 'photo',
    section: 'personal',
    label: 'পাসপোর্ট সাইজ ছবি আপলোড',
    helpText: 'সদ্য তোলা স্পষ্ট ছবি (JPG, PNG বা WebP)। সিস্টেম স্বয়ংক্রিয়ভাবে ছবিটি অপ্টিমাইজ করবে।',
    visible: true,
    required: false,
    colSpan: 2,
  },
  fullName: {
    key: 'fullName',
    section: 'personal',
    label: 'আবেদনকারীর পূর্ণ নাম',
    placeholder: 'যেমন: মোঃ তানভীর আহমেদ',
    visible: true,
    required: true,
    locked: true,
    colSpan: 1,
  },
  fatherName: {
    key: 'fatherName',
    section: 'personal',
    label: 'পিতার নাম',
    placeholder: 'পিতার পূর্ণ নাম লিখুন',
    visible: true,
    required: true,
    colSpan: 1,
  },
  motherName: {
    key: 'motherName',
    section: 'personal',
    label: 'মাতার নাম',
    placeholder: 'মাতার পূর্ণ নাম লিখুন',
    visible: true,
    required: true,
    colSpan: 1,
  },
  dateOfBirth: {
    key: 'dateOfBirth',
    section: 'personal',
    label: 'জন্ম তারিখ',
    visible: true,
    required: true,
    colSpan: 1,
  },
  gender: {
    key: 'gender',
    section: 'personal',
    label: 'লিঙ্গ',
    visible: true,
    required: true,
    colSpan: 1,
  },
  mobile: {
    key: 'mobile',
    section: 'personal',
    label: 'মোবাইল নম্বর (সচল ও ইউনিক)',
    placeholder: '017XXXXXXXX',
    visible: true,
    required: true,
    locked: true,
    colSpan: 1,
  },
  altMobile: {
    key: 'altMobile',
    section: 'personal',
    label: 'বিকল্প মোবাইল নম্বর',
    placeholder: '018XXXXXXXX (ঐচ্ছিক)',
    visible: true,
    required: false,
    colSpan: 1,
  },
  email: {
    key: 'email',
    section: 'personal',
    label: 'ই-মেইল ঠিকানা',
    placeholder: 'example@gmail.com',
    visible: true,
    required: true,
    colSpan: 1,
  },
  upazila: {
    key: 'upazila',
    section: 'personal',
    label: 'উপজেলা',
    visible: true,
    required: true,
    colSpan: 1,
  },
  district: {
    key: 'district',
    section: 'personal',
    label: 'জেলা',
    visible: true,
    required: true,
    colSpan: 1,
  },
  nidOrBirthReg: {
    key: 'nidOrBirthReg',
    section: 'personal',
    label: 'জাতীয় পরিচয়পত্র নম্বর অথবা জন্মনিবন্ধন নম্বর',
    placeholder: '১০/১৩/১৭ ডিজিটের NID বা জন্মনিবন্ধন নম্বর',
    visible: true,
    required: false,
    colSpan: 2,
  },
  presentAddress: {
    key: 'presentAddress',
    section: 'personal',
    label: 'বর্তমান ঠিকানা',
    placeholder: 'গ্রাম/মহল্লা, ওয়ার্ড/ইউনিয়ন, ডাকঘর',
    visible: true,
    required: true,
    colSpan: 2,
  },
  permanentAddress: {
    key: 'permanentAddress',
    section: 'personal',
    label: 'স্থায়ী ঠিকানা',
    placeholder: 'গ্রাম/মহল্লা, ওয়ার্ড/ইউনিয়ন, ডাকঘর',
    visible: true,
    required: true,
    colSpan: 2,
  },
  qualifications: {
    key: 'qualifications',
    section: 'education',
    label: 'অর্জিত শিক্ষাগত যোগ্যতা নির্বাচন করুন (একাধিক প্রযোজ্য)',
    visible: true,
    required: true,
    colSpan: 2,
  },
  latestEducation: {
    key: 'latestEducation',
    section: 'education',
    label: 'সর্বশেষ শিক্ষাগত যোগ্যতা',
    visible: true,
    required: true,
    colSpan: 1,
  },
  institutionName: {
    key: 'institutionName',
    section: 'education',
    label: 'শিক্ষা প্রতিষ্ঠানের নাম',
    placeholder: 'স্কুল / কলেজ / বিশ্ববিদ্যালয়ের নাম',
    visible: true,
    required: true,
    colSpan: 1,
  },
  passingYear: {
    key: 'passingYear',
    section: 'education',
    label: 'পাসের সাল',
    placeholder: 'যেমন: 2023',
    visible: true,
    required: true,
    colSpan: 1,
  },
  groupOrDept: {
    key: 'groupOrDept',
    section: 'education',
    label: 'বিভাগ / গ্রুপ',
    placeholder: 'বিজ্ঞান / মানবিক / ব্যবসায় শিক্ষা / সিএসই',
    visible: true,
    required: false,
    colSpan: 1,
  },
  gpa: {
    key: 'gpa',
    section: 'education',
    label: 'ফলাফল / GPA',
    placeholder: 'যেমন: 4.50 / 3.65',
    visible: true,
    required: false,
    colSpan: 1,
  },
  deviceOwnership: {
    key: 'deviceOwnership',
    section: 'skills',
    label: 'আপনার কি নিজস্ব Laptop বা Desktop Computer আছে?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  regularComputerUse: {
    key: 'regularComputerUse',
    section: 'skills',
    label: 'আপনি কি নিয়মিত কম্পিউটার ব্যবহার করেন?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  computerExperience: {
    key: 'computerExperience',
    section: 'skills',
    label: 'কম্পিউটার পরিচালনায় আপনার অভিজ্ঞতা কেমন?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  banglaTyping: {
    key: 'banglaTyping',
    section: 'skills',
    label: 'আপনি কি বাংলা টাইপিং জানেন?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  englishTyping: {
    key: 'englishTyping',
    section: 'skills',
    label: 'আপনি কি ইংরেজি টাইপিং জানেন?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  englishTypingSpeed: {
    key: 'englishTypingSpeed',
    section: 'skills',
    label: 'আপনার আনুমানিক ইংরেজি টাইপিং গতি কত?',
    visible: true,
    required: true,
    colSpan: 1,
  },
  skill_msWord: {
    key: 'skill_msWord',
    section: 'skills',
    label: 'আপনি কি Microsoft Word ব্যবহার করতে পারেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_msExcel: {
    key: 'skill_msExcel',
    section: 'skills',
    label: 'আপনি কি Microsoft Excel ব্যবহার করতে পারেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_sendEmail: {
    key: 'skill_sendEmail',
    section: 'skills',
    label: 'আপনি কি ই-মেইল পাঠাতে পারেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_internetBrowsing: {
    key: 'skill_internetBrowsing',
    section: 'skills',
    label: 'আপনি কি ইন্টারনেট ব্রাউজিং করতে পারেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_googleDrive: {
    key: 'skill_googleDrive',
    section: 'skills',
    label: 'আপনি কি Google Drive ব্যবহার করেছেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_priorOnlineTraining: {
    key: 'skill_priorOnlineTraining',
    section: 'skills',
    label: 'আপনি কি আগে কোনো অনলাইন প্রশিক্ষণ নিয়েছেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_priorFreelancing: {
    key: 'skill_priorFreelancing',
    section: 'skills',
    label: 'আপনি কি আগে ফ্রিল্যান্সিং করেছেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_knowMarketplaces: {
    key: 'skill_knowMarketplaces',
    section: 'skills',
    label: 'Fiverr বা Upwork সম্পর্কে জানেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  skill_knowFreelancingFields: {
    key: 'skill_knowFreelancingFields',
    section: 'skills',
    label: 'আপনি কি Graphic Design, Digital Marketing, Web Design বা Data Entry সম্পর্কে জানেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_full30Days: {
    key: 'commit_full30Days',
    section: 'commitment',
    label: 'আপনি কি টানা ৩০ দিন প্রশিক্ষণে অংশগ্রহণ করতে পারবেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_punctualDaily: {
    key: 'commit_punctualDaily',
    section: 'commitment',
    label: 'প্রতিদিন নির্ধারিত সময়ে উপস্থিত থাকতে পারবেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_regularPractice: {
    key: 'commit_regularPractice',
    section: 'commitment',
    label: 'নিয়মিত অনুশীলন করতে পারবেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_fourToSixHours: {
    key: 'commit_fourToSixHours',
    section: 'commitment',
    label: 'প্রশিক্ষণের জন্য প্রতিদিন কমপক্ষে ৪–৬ ঘণ্টা সময় দিতে পারবেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_regularClassPledge: {
    key: 'commit_regularClassPledge',
    section: 'commitment',
    label: 'প্রশিক্ষণ চলাকালে নিয়মিত ক্লাসে উপস্থিত থাকার অঙ্গীকার করছেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_useOwnComputer: {
    key: 'commit_useOwnComputer',
    section: 'commitment',
    label: 'নিজের Laptop/Computer ব্যবহার করতে পারবেন?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  commit_continueFreelancing: {
    key: 'commit_continueFreelancing',
    section: 'commitment',
    label: 'প্রশিক্ষণ শেষে ফ্রিল্যান্সিং বিষয়ে কাজ চালিয়ে যাওয়ার আগ্রহ আছে?',
    visible: true,
    required: false,
    colSpan: 2,
  },
  motivation: {
    key: 'motivation',
    section: 'additional',
    label: 'প্রশিক্ষণে অংশগ্রহণের আগ্রহের কারণ',
    placeholder: 'কেন এই ফ্রিল্যান্সিং প্রশিক্ষণে অংশগ্রহণ করতে চান তা সংক্ষেপে লিখুন...',
    visible: true,
    required: false,
    colSpan: 2,
  },
  aboutSelf: {
    key: 'aboutSelf',
    section: 'additional',
    label: 'নিজের সম্পর্কে সংক্ষিপ্ত বিবরণ',
    placeholder: 'আপনার লক্ষ্য ও বর্তমান অবস্থা সম্পর্কে সংক্ষেপে লিখুন...',
    visible: true,
    required: false,
    colSpan: 2,
  },
  specialSkills: {
    key: 'specialSkills',
    section: 'additional',
    label: 'বিশেষ কোনো দক্ষতা থাকলে উল্লেখ করুন',
    placeholder: 'যেমন: Photoshop, Canva, HTML/CSS, Video Editing, ইংরেজি দক্ষতা',
    visible: true,
    required: false,
    colSpan: 2,
  },
};

export const DEFAULT_REGISTRATION_FORM_CONFIG: RegistrationFormConfig = {
  version: 1,
  design: {
    formTitle: 'প্রশিক্ষণার্থী নিবন্ধন ফরম',
    formSubtitle:
      'তারকাচিহ্নিত (*) ঘরগুলো পূরণ করা বাধ্যতামূলক। একটি মোবাইল নম্বর দিয়ে কেবল একবারই আবেদন করা যাবে।',
    declarationText:
      'আমি নিশ্চিত করছি যে, আবেদনপত্রে প্রদত্ত সকল তথ্য সঠিক এবং আমি প্রশিক্ষণের নিয়ম-কানুন মেনে চলতে সম্মত।',
    submitButtonText: 'আবেদন জমা দিন',
    themePreset: 'navy',
    layoutStyle: 'single_page',
    columns: 2,
    headerStyle: 'clean',
    cardStyle: 'bordered',
    spacing: 'comfortable',
    showLogo: false,
    showSectionNumbers: true,
  },
  sectionOrder: ['personal', 'education', 'skills', 'commitment', 'additional'],
  sections: DEFAULT_SECTIONS,
  fields: DEFAULT_FIELDS,
  customFields: [],
};

function createDefaultSkillPoints(): Record<
  keyof ApplicantSkillsMap,
  Record<TriSkillOption, number>
> {
  const map = {} as Record<keyof ApplicantSkillsMap, Record<TriSkillOption, number>>;
  SKILL_QUESTIONS.forEach((sq) => {
    map[sq.key] = { হ্যাঁ: 0, মোটামুটি: 0, না: 0 };
  });
  return map;
}

function createDefaultCommitmentPoints(): Record<
  keyof ApplicantCommitmentMap,
  Record<YesNoOption, number>
> {
  const map = {} as Record<keyof ApplicantCommitmentMap, Record<YesNoOption, number>>;
  COMMITMENT_QUESTIONS.forEach((cq) => {
    map[cq.key] = { হ্যাঁ: 0, না: 0 };
  });
  return map;
}

export const DEFAULT_SCORING_CONFIG: RegistrationScoringConfig = {
  version: 1,
  enabled: true,
  passThreshold: 5,
  educationMode: 'highest',
  educationPoints: {
    'SSC / সমমান': 1,
    'HSC / সমমান': 2,
    'Honours / স্নাতক': 3,
    'Masters / স্নাতকোত্তর': 4,
    অন্যান্য: 0,
  },
  devicePoints: {
    'Laptop আছে': 2,
    'Desktop আছে': 2,
    'উভয়ই আছে': 2,
    'কোনোটিই নেই': 0,
  },
  regularUsePoints: {
    হ্যাঁ: 0,
    না: 0,
  },
  experiencePoints: {
    'কোনো অভিজ্ঞতা নেই': 0,
    প্রাথমিক: 1,
    মাঝারি: 2,
    ভালো: 2,
    'অত্যন্ত ভালো': 2,
  },
  typingMode: 'any',
  typingAnyPoints: 2,
  banglaTypingPoints: {
    হ্যাঁ: 2,
    না: 0,
  },
  englishTypingPoints: {
    হ্যাঁ: 2,
    না: 0,
  },
  typingSpeedPoints: {
    '১০ WPM-এর কম': 0,
    '১০–২০ WPM': 0,
    '২০–৩০ WPM': 0,
    '৩০–৪০ WPM': 0,
    '৪০ WPM-এর বেশি': 0,
  },
  genderPoints: {
    পুরুষ: 0,
    নারী: 0,
    অন্যান্য: 0,
  },
  skillPoints: createDefaultSkillPoints(),
  commitmentPoints: createDefaultCommitmentPoints(),
  filledBonusPoints: {
    photo: 0,
    nidOrBirthReg: 0,
    email: 0,
    gpa: 0,
    specialSkills: 0,
    motivation: 0,
  },
  customFieldOptionPoints: {},
  customFieldFilledPoints: {},
};

export function cloneFormConfig(cfg: RegistrationFormConfig): RegistrationFormConfig {
  return JSON.parse(JSON.stringify(cfg)) as RegistrationFormConfig;
}

export function cloneScoringConfig(cfg: RegistrationScoringConfig): RegistrationScoringConfig {
  return JSON.parse(JSON.stringify(cfg)) as RegistrationScoringConfig;
}

export function mergeFormConfig(raw: unknown): RegistrationFormConfig {
  const base = cloneFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<RegistrationFormConfig>;

  if (obj.design && typeof obj.design === 'object') {
    const validTheme =
      obj.design.themePreset && obj.design.themePreset in FORM_THEME_PRESETS
        ? obj.design.themePreset
        : base.design.themePreset;
    base.design = {
      ...base.design,
      ...obj.design,
      themePreset: validTheme,
      columns: obj.design.columns === 1 ? 1 : 2,
      layoutStyle: obj.design.layoutStyle === 'stepped' ? 'stepped' : 'single_page',
      headerStyle:
        obj.design.headerStyle === 'banner' || obj.design.headerStyle === 'centered'
          ? obj.design.headerStyle
          : 'clean',
      cardStyle:
        obj.design.cardStyle === 'elevated' || obj.design.cardStyle === 'flat'
          ? obj.design.cardStyle
          : 'bordered',
      spacing: obj.design.spacing === 'compact' ? 'compact' : 'comfortable',
      showLogo: Boolean(obj.design.showLogo),
      showSectionNumbers:
        obj.design.showSectionNumbers === undefined ? true : Boolean(obj.design.showSectionNumbers),
    };
  }

  const allSectionIds: FormSectionId[] = [
    'personal',
    'education',
    'skills',
    'commitment',
    'additional',
  ];
  if (Array.isArray(obj.sectionOrder)) {
    const valid = obj.sectionOrder.filter((id): id is FormSectionId =>
      allSectionIds.includes(id as FormSectionId)
    );
    const missing = allSectionIds.filter((id) => !valid.includes(id));
    base.sectionOrder = [...valid, ...missing];
  }

  if (obj.sections && typeof obj.sections === 'object') {
    allSectionIds.forEach((secId) => {
      const incoming = obj.sections?.[secId];
      if (incoming && typeof incoming === 'object') {
        base.sections[secId] = {
          ...base.sections[secId],
          title:
            typeof incoming.title === 'string' && incoming.title.trim()
              ? incoming.title.trim().slice(0, 140)
              : base.sections[secId].title,
          subtitle:
            typeof incoming.subtitle === 'string'
              ? incoming.subtitle.slice(0, 300)
              : base.sections[secId].subtitle,
          visible: incoming.visible === undefined ? true : Boolean(incoming.visible),
        };
      }
    });
  }

  if (obj.fields && typeof obj.fields === 'object') {
    BUILT_IN_FIELD_ORDER.forEach((key) => {
      const incoming = obj.fields?.[key];
      if (incoming && typeof incoming === 'object') {
        const def = base.fields[key];
        const locked = Boolean(def.locked);
        const visible = locked ? true : incoming.visible === undefined ? def.visible : Boolean(incoming.visible);
        const required = locked
          ? true
          : !visible
            ? false
            : incoming.required === undefined
              ? def.required
              : Boolean(incoming.required);
        base.fields[key] = {
          ...def,
          label:
            typeof incoming.label === 'string' && incoming.label.trim()
              ? incoming.label.trim().slice(0, 220)
              : def.label,
          placeholder:
            typeof incoming.placeholder === 'string'
              ? incoming.placeholder.slice(0, 220)
              : def.placeholder,
          helpText:
            typeof incoming.helpText === 'string'
              ? incoming.helpText.slice(0, 300)
              : def.helpText,
          visible,
          required,
          locked,
        };
      }
    });
  }

  // Personal section stays visible because locked fields (fullName, mobile) reside there
  base.sections.personal.visible = true;

  if (Array.isArray(obj.customFields)) {
    base.customFields = obj.customFields
      .filter((cf): cf is CustomFieldDef => Boolean(cf && typeof cf === 'object' && typeof cf.id === 'string'))
      .slice(0, 25)
      .map((cf) => {
        const safeId = cf.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `cf_${Date.now()}`;
        const sec: FormSectionId = allSectionIds.includes(cf.section) ? cf.section : 'additional';
        const validTypes = ['text', 'textarea', 'number', 'date', 'select', 'radio', 'yes_no'] as const;
        const type = validTypes.includes(cf.type) ? cf.type : 'text';
        const visible = cf.visible === undefined ? true : Boolean(cf.visible);
        return {
          id: safeId,
          section: sec,
          label: String(cf.label || 'নতুন ফিল্ড').trim().slice(0, 180),
          placeholder: String(cf.placeholder || '').slice(0, 200),
          helpText: String(cf.helpText || '').slice(0, 260),
          type,
          options: Array.isArray(cf.options)
            ? cf.options.map((o) => String(o || '').trim().slice(0, 100)).filter(Boolean).slice(0, 20)
            : [],
          visible,
          required: visible ? Boolean(cf.required) : false,
          colSpan: cf.colSpan === 2 ? 2 : 1,
        };
      });
  }

  return base;
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(-100, Math.min(1000, Math.round(n * 100) / 100));
}

export function mergeScoringConfig(raw: unknown): RegistrationScoringConfig {
  const base = cloneScoringConfig(DEFAULT_SCORING_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<RegistrationScoringConfig>;

  base.enabled = obj.enabled === undefined ? true : Boolean(obj.enabled);
  base.passThreshold = Math.max(0, safeNum(obj.passThreshold, base.passThreshold));
  base.educationMode = obj.educationMode === 'sum' ? 'sum' : 'highest';
  base.typingMode = obj.typingMode === 'separate' ? 'separate' : 'any';
  base.typingAnyPoints = safeNum(obj.typingAnyPoints, base.typingAnyPoints);

  const mergeRecord = (target: Record<string, number>, src?: Record<string, number>) => {
    if (!src || typeof src !== 'object') return;
    Object.keys(target).forEach((k) => {
      if (k in src) target[k] = safeNum(src[k], target[k]);
    });
  };

  mergeRecord(base.educationPoints, obj.educationPoints);
  mergeRecord(base.devicePoints, obj.devicePoints);
  mergeRecord(base.regularUsePoints, obj.regularUsePoints);
  mergeRecord(base.experiencePoints, obj.experiencePoints);
  mergeRecord(base.banglaTypingPoints, obj.banglaTypingPoints);
  mergeRecord(base.englishTypingPoints, obj.englishTypingPoints);
  mergeRecord(base.typingSpeedPoints, obj.typingSpeedPoints);
  mergeRecord(base.genderPoints, obj.genderPoints);

  if (obj.skillPoints && typeof obj.skillPoints === 'object') {
    SKILL_QUESTIONS.forEach((sq) => {
      const incoming = obj.skillPoints?.[sq.key];
      if (incoming && typeof incoming === 'object') {
        base.skillPoints[sq.key] = {
          হ্যাঁ: safeNum(incoming['হ্যাঁ'], 0),
          মোটামুটি: safeNum(incoming['মোটামুটি'], 0),
          না: safeNum(incoming['না'], 0),
        };
      }
    });
  }

  if (obj.commitmentPoints && typeof obj.commitmentPoints === 'object') {
    COMMITMENT_QUESTIONS.forEach((cq) => {
      const incoming = obj.commitmentPoints?.[cq.key];
      if (incoming && typeof incoming === 'object') {
        base.commitmentPoints[cq.key] = {
          হ্যাঁ: safeNum(incoming['হ্যাঁ'], 0),
          না: safeNum(incoming['না'], 0),
        };
      }
    });
  }

  if (obj.filledBonusPoints && typeof obj.filledBonusPoints === 'object') {
    base.filledBonusPoints = {
      photo: safeNum(obj.filledBonusPoints.photo, 0),
      nidOrBirthReg: safeNum(obj.filledBonusPoints.nidOrBirthReg, 0),
      email: safeNum(obj.filledBonusPoints.email, 0),
      gpa: safeNum(obj.filledBonusPoints.gpa, 0),
      specialSkills: safeNum(obj.filledBonusPoints.specialSkills, 0),
      motivation: safeNum(obj.filledBonusPoints.motivation, 0),
    };
  }

  if (obj.customFieldOptionPoints && typeof obj.customFieldOptionPoints === 'object') {
    const out: Record<string, Record<string, number>> = {};
    Object.entries(obj.customFieldOptionPoints).forEach(([cfId, optMap]) => {
      if (optMap && typeof optMap === 'object') {
        out[cfId] = {};
        Object.entries(optMap).forEach(([opt, pts]) => {
          out[cfId][opt] = safeNum(pts, 0);
        });
      }
    });
    base.customFieldOptionPoints = out;
  }

  if (obj.customFieldFilledPoints && typeof obj.customFieldFilledPoints === 'object') {
    const out: Record<string, number> = {};
    Object.entries(obj.customFieldFilledPoints).forEach(([cfId, pts]) => {
      out[cfId] = safeNum(pts, 0);
    });
    base.customFieldFilledPoints = out;
  }

  return base;
}

export function computeMaxPossibleScore(
  scoring: RegistrationScoringConfig,
  formConfig: RegistrationFormConfig
): number {
  if (!scoring.enabled) return 0;
  let max = 0;

  const isFieldVisible = (key: BuiltInFieldKey) => {
    const f = formConfig.fields[key];
    return Boolean(f?.visible && formConfig.sections[f.section]?.visible);
  };

  // Education
  if (isFieldVisible('qualifications') || isFieldVisible('latestEducation')) {
    const vals = QUALIFICATION_OPTIONS.map((q) => Math.max(0, scoring.educationPoints[q] || 0));
    if (scoring.educationMode === 'sum' && isFieldVisible('qualifications')) {
      max += vals.reduce((a, b) => a + b, 0);
    } else {
      max += Math.max(0, ...vals);
    }
  }

  // Device
  if (isFieldVisible('deviceOwnership')) {
    max += Math.max(0, ...DEVICE_OPTIONS.map((o) => scoring.devicePoints[o] || 0));
  }

  // Regular computer use
  if (isFieldVisible('regularComputerUse')) {
    max += Math.max(0, scoring.regularUsePoints['হ্যাঁ'] || 0, scoring.regularUsePoints['না'] || 0);
  }

  // Computer experience
  if (isFieldVisible('computerExperience')) {
    max += Math.max(0, ...EXPERIENCE_OPTIONS.map((o) => scoring.experiencePoints[o] || 0));
  }

  // Typing
  const bnVis = isFieldVisible('banglaTyping');
  const enVis = isFieldVisible('englishTyping');
  if (scoring.typingMode === 'any') {
    if (bnVis || enVis) max += Math.max(0, scoring.typingAnyPoints || 0);
  } else {
    if (bnVis) {
      max += Math.max(
        0,
        scoring.banglaTypingPoints['হ্যাঁ'] || 0,
        scoring.banglaTypingPoints['না'] || 0
      );
    }
    if (enVis) {
      max += Math.max(
        0,
        scoring.englishTypingPoints['হ্যাঁ'] || 0,
        scoring.englishTypingPoints['না'] || 0
      );
    }
  }

  if (isFieldVisible('englishTypingSpeed')) {
    max += Math.max(0, ...TYPING_SPEED_OPTIONS.map((o) => scoring.typingSpeedPoints[o] || 0));
  }

  if (isFieldVisible('gender')) {
    max += Math.max(
      0,
      scoring.genderPoints['পুরুষ'] || 0,
      scoring.genderPoints['নারী'] || 0,
      scoring.genderPoints['অন্যান্য'] || 0
    );
  }

  SKILL_QUESTIONS.forEach((sq) => {
    const fKey = `skill_${sq.key}` as BuiltInFieldKey;
    if (isFieldVisible(fKey)) {
      const m = scoring.skillPoints[sq.key];
      if (m) max += Math.max(0, m['হ্যাঁ'] || 0, m['মোটামুটি'] || 0, m['না'] || 0);
    }
  });

  COMMITMENT_QUESTIONS.forEach((cq) => {
    const fKey = `commit_${cq.key}` as BuiltInFieldKey;
    if (isFieldVisible(fKey)) {
      const m = scoring.commitmentPoints[cq.key];
      if (m) max += Math.max(0, m['হ্যাঁ'] || 0, m['না'] || 0);
    }
  });

  const bonusKeys: (keyof RegistrationScoringConfig['filledBonusPoints'])[] = [
    'photo',
    'nidOrBirthReg',
    'email',
    'gpa',
    'specialSkills',
    'motivation',
  ];
  bonusKeys.forEach((k) => {
    if (isFieldVisible(k)) {
      max += Math.max(0, scoring.filledBonusPoints[k] || 0);
    }
  });

  formConfig.customFields.forEach((cf) => {
    if (!cf.visible || !formConfig.sections[cf.section]?.visible) return;
    if (cf.type === 'select' || cf.type === 'radio' || cf.type === 'yes_no') {
      const opts = cf.type === 'yes_no' ? ['হ্যাঁ', 'না'] : cf.options;
      const map = scoring.customFieldOptionPoints[cf.id] || {};
      max += Math.max(0, ...opts.map((o) => map[o] || 0));
    } else {
      max += Math.max(0, scoring.customFieldFilledPoints[cf.id] || 0);
    }
  });

  return Math.round(max * 100) / 100;
}

export function calculateApplicantScore(
  applicant: Partial<Applicant>,
  scoring: RegistrationScoringConfig,
  formConfig: RegistrationFormConfig
): CalculatedApplicantScore {
  const maxPossible = computeMaxPossibleScore(scoring, formConfig);
  if (!scoring.enabled) {
    return { total: 0, maxPossible: 0, meetsThreshold: true, breakdown: [] };
  }

  const breakdown: ScoreBreakdownItem[] = [];
  const push = (category: string, label: string, value: string, points: number) => {
    const rounded = Math.round(points * 100) / 100;
    if (rounded !== 0) {
      breakdown.push({ category, label, value, points: rounded });
    }
  };

  // 1. Education
  const quals = Array.isArray(applicant.qualifications) ? applicant.qualifications.filter(Boolean) : [];
  const eduPool = quals.length > 0 ? quals : applicant.latestEducation ? [applicant.latestEducation] : [];
  if (eduPool.length > 0) {
    if (scoring.educationMode === 'sum') {
      eduPool.forEach((q) => {
        const pts = scoring.educationPoints[q] || 0;
        push('শিক্ষা', 'শিক্ষাগত যোগ্যতা', q, pts);
      });
    } else {
      let bestLabel = eduPool[0];
      let bestPts = scoring.educationPoints[bestLabel] || 0;
      eduPool.forEach((q) => {
        const pts = scoring.educationPoints[q] || 0;
        if (pts > bestPts) {
          bestPts = pts;
          bestLabel = q;
        }
      });
      // Also check latestEducation if it has higher weight
      if (applicant.latestEducation) {
        const latestPts = scoring.educationPoints[applicant.latestEducation] || 0;
        if (latestPts > bestPts) {
          bestPts = latestPts;
          bestLabel = applicant.latestEducation;
        }
      }
      push('শিক্ষা', 'সর্বোচ্চ শিক্ষাগত যোগ্যতা', bestLabel, bestPts);
    }
  }

  // 2. Device
  if (applicant.deviceOwnership) {
    push(
      'কম্পিউটার',
      formConfig.fields.deviceOwnership?.label || 'নিজস্ব ল্যাপটপ/কম্পিউটার',
      applicant.deviceOwnership,
      scoring.devicePoints[applicant.deviceOwnership] || 0
    );
  }

  // 3. Regular use
  if (applicant.regularComputerUse) {
    push(
      'কম্পিউটার',
      'নিয়মিত কম্পিউটার ব্যবহার',
      applicant.regularComputerUse,
      scoring.regularUsePoints[applicant.regularComputerUse] || 0
    );
  }

  // 4. Experience
  if (applicant.computerExperience) {
    push(
      'কম্পিউটার',
      'কম্পিউটার পরিচালনার অভিজ্ঞতা',
      applicant.computerExperience,
      scoring.experiencePoints[applicant.computerExperience] || 0
    );
  }

  // 5. Typing
  if (scoring.typingMode === 'any') {
    const hasBn = applicant.banglaTyping === 'হ্যাঁ';
    const hasEn = applicant.englishTyping === 'হ্যাঁ';
    if (hasBn || hasEn) {
      const labelVal = hasBn && hasEn ? 'বাংলা ও ইংরেজি' : hasBn ? 'বাংলা' : 'ইংরেজি';
      push('টাইপিং', 'টাইপিং দক্ষতা (যেকোনো একটি)', labelVal, scoring.typingAnyPoints || 0);
    }
  } else {
    if (applicant.banglaTyping) {
      push(
        'টাইপিং',
        'বাংলা টাইপিং',
        applicant.banglaTyping,
        scoring.banglaTypingPoints[applicant.banglaTyping] || 0
      );
    }
    if (applicant.englishTyping) {
      push(
        'টাইপিং',
        'ইংরেজি টাইপিং',
        applicant.englishTyping,
        scoring.englishTypingPoints[applicant.englishTyping] || 0
      );
    }
  }

  if (applicant.englishTypingSpeed) {
    push(
      'টাইপিং',
      'ইংরেজি টাইপিং গতি',
      applicant.englishTypingSpeed,
      scoring.typingSpeedPoints[applicant.englishTypingSpeed] || 0
    );
  }

  // 6. Gender priority (optional)
  if (applicant.gender) {
    push('ব্যক্তিগত', 'লিঙ্গ', applicant.gender, scoring.genderPoints[applicant.gender] || 0);
  }

  // 7. Skill questions 7-15
  if (applicant.skills) {
    SKILL_QUESTIONS.forEach((sq) => {
      const ans = applicant.skills?.[sq.key];
      if (!ans) return;
      const pts = scoring.skillPoints[sq.key]?.[ans] || 0;
      const fieldLabel = formConfig.fields[`skill_${sq.key}` as BuiltInFieldKey]?.label || sq.label;
      push('দক্ষতা', fieldLabel, ans, pts);
    });
  }

  // 8. Commitment questions 1-7
  if (applicant.commitment) {
    COMMITMENT_QUESTIONS.forEach((cq) => {
      const ans = applicant.commitment?.[cq.key];
      if (!ans) return;
      const pts = scoring.commitmentPoints[cq.key]?.[ans] || 0;
      const fieldLabel =
        formConfig.fields[`commit_${cq.key}` as BuiltInFieldKey]?.label || cq.label;
      push('অঙ্গীকার', fieldLabel, ans, pts);
    });
  }

  // 9. Filled bonus points
  if (applicant.hasPhoto) {
    push('অতিরিক্ত', 'পাসপোর্ট ছবি সংযুক্ত', 'হ্যাঁ', scoring.filledBonusPoints.photo || 0);
  }
  if (applicant.nidOrBirthReg?.trim()) {
    push('অতিরিক্ত', 'NID / জন্মনিবন্ধন নম্বর', 'প্রদত্ত', scoring.filledBonusPoints.nidOrBirthReg || 0);
  }
  if (applicant.email?.trim()) {
    push('অতিরিক্ত', 'ই-মেইল ঠিকানা', 'প্রদত্ত', scoring.filledBonusPoints.email || 0);
  }
  if (applicant.gpa?.trim()) {
    push('শিক্ষা', 'ফলাফল / GPA উল্লেখ', applicant.gpa.trim(), scoring.filledBonusPoints.gpa || 0);
  }
  if (applicant.specialSkills?.trim()) {
    push('অতিরিক্ত', 'বিশেষ দক্ষতা উল্লেখ', 'প্রদত্ত', scoring.filledBonusPoints.specialSkills || 0);
  }
  if (applicant.motivation?.trim()) {
    push('অতিরিক্ত', 'আগ্রহের কারণ উল্লেখ', 'প্রদত্ত', scoring.filledBonusPoints.motivation || 0);
  }

  // 10. Custom fields
  const customMap = applicant.customFields || {};
  formConfig.customFields.forEach((cf) => {
    const val = (customMap[cf.id] || '').trim();
    if (!val) return;
    if (cf.type === 'select' || cf.type === 'radio' || cf.type === 'yes_no') {
      const pts = scoring.customFieldOptionPoints[cf.id]?.[val] || 0;
      push('কাস্টম ফিল্ড', cf.label, val, pts);
    } else {
      const pts = scoring.customFieldFilledPoints[cf.id] || 0;
      push('কাস্টম ফিল্ড', cf.label, val, pts);
    }
  });

  const total = Math.round(breakdown.reduce((sum, item) => sum + item.points, 0) * 100) / 100;
  return {
    total,
    maxPossible,
    meetsThreshold: total >= scoring.passThreshold,
    breakdown,
  };
}

export function formatScoreBn(val: number): string {
  const num = Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
  const map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return num.replace(/\d/g, (d) => map[Number(d)]);
}
