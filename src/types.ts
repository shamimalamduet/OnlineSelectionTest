import type { Timestamp } from 'firebase/firestore';

export type ApplicantStatus = 'pending' | 'approved' | 'rejected' | 'shortlisted' | 'selected';
export type GenderOption = 'পুরুষ' | 'নারী' | 'অন্যান্য';
export type YesNoOption = 'হ্যাঁ' | 'না';
export type TriSkillOption = 'হ্যাঁ' | 'না' | 'মোটামুটি';

export type QuestionType =
  | 'mcq'
  | 'short_answer'
  | 'english_typing'
  | 'bangla_typing'
  | 'true_false'
  | 'fill_blank';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type ExamDifficultyMode = 'easy' | 'medium' | 'hard' | 'mixed';

export type AttemptStatus =
  | 'in_progress'
  | 'warning'
  | 'submitted'
  | 'auto_submitted'
  | 'disqualified';

export type SelectionStatus = 'pending' | 'selected' | 'waiting' | 'not_selected';

export type ViolationEventType =
  | 'tab_switch'
  | 'visibility_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'cut_attempt'
  | 'right_click'
  | 'page_refresh'
  | 'reconnect'
  | 'exam_started'
  | 'exam_submitted'
  | 'auto_submitted'
  | 'disqualified';

export interface SystemSettings {
  organizationName: string;
  officeName: string;
  location: string;
  programName: string;
  examTitle: string;
  examDate: string;
  defaultDurationMin: number;
  defaultPassMarks: number;
  maxAttempts: number;
  maxViolations: number;
  warningMessage1: string;
  warningMessage2: string;
  autoSubmitPolicy: 'auto_submit' | 'disqualify';
  registrationOpen: boolean;
  examOpen: boolean;
  resultsPublished: boolean;
  otpRequired: boolean;
  logoUrl: string;
  contactPhone: string;
  contactEmail: string;
  noticeText: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'admin' | 'evaluator';
  createdAt?: Timestamp;
  addedBy: string;
}

export interface ApplicantSkillsMap {
  msWord: TriSkillOption;
  msExcel: TriSkillOption;
  sendEmail: TriSkillOption;
  internetBrowsing: TriSkillOption;
  googleDrive: TriSkillOption;
  priorOnlineTraining: TriSkillOption;
  priorFreelancing: TriSkillOption;
  knowMarketplaces: TriSkillOption;
  knowFreelancingFields: TriSkillOption;
}

export interface ApplicantCommitmentMap {
  full30Days: YesNoOption;
  punctualDaily: YesNoOption;
  regularPractice: YesNoOption;
  fourToSixHours: YesNoOption;
  regularClassPledge: YesNoOption;
  useOwnComputer: YesNoOption;
  continueFreelancing: YesNoOption;
}

export interface Applicant {
  applicantId: string;
  ownerUid: string;
  ownerEmail?: string;
  fullName: string;
  fatherName: string;
  motherName: string;
  dateOfBirth: string;
  gender: GenderOption | '';
  mobile: string;
  normalizedMobile: string;
  altMobile?: string;
  email?: string;
  presentAddress: string;
  permanentAddress: string;
  upazila: string;
  district: string;
  nidOrBirthReg?: string;
  hasPhoto?: boolean;
  qualifications: string[];
  latestEducation: string;
  institutionName: string;
  passingYear: string;
  groupOrDept?: string;
  gpa?: string;
  deviceOwnership: string;
  regularComputerUse: YesNoOption | '';
  computerExperience: string;
  banglaTyping: YesNoOption | '';
  englishTyping: YesNoOption | '';
  englishTypingSpeed: string;
  skills: ApplicantSkillsMap;
  commitment: ApplicantCommitmentMap;
  allCommitmentsYes?: boolean;
  motivation?: string;
  aboutSelf?: string;
  specialSkills?: string;
  customFields?: Record<string, string>;
  screeningScore?: number;
  formId?: string;
  formTitle?: string;
  declarationAccepted: boolean;
  status: ApplicantStatus;
  adminNote?: string;
  reviewedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QuestionCategory {
  id: string;
  name: string;
  description: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export const QUESTION_CLASS_LEVELS = [
  'SSC / সমমান',
  'HSC / সমমান',
  'Honours / স্নাতক',
  'Masters / স্নাতকোত্তর',
] as const;

export type QuestionClassLevel = (typeof QUESTION_CLASS_LEVELS)[number];

export const QUESTION_CLASS_SHORT_LABELS: Record<QuestionClassLevel, string> = {
  'SSC / সমমান': 'SSC',
  'HSC / সমমান': 'HSC',
  'Honours / স্নাতক': 'Honours',
  'Masters / স্নাতকোত্তর': 'Masters',
};

export const STARTER_QUESTION_CATEGORIES: { name: string; description: string }[] = [
  { name: 'কম্পিউটার মৌলিক জ্ঞান', description: 'হার্ডওয়্যার, সফটওয়্যার, অপারেটিং সিস্টেম ও শর্টকাট' },
  { name: 'MS Word ও ডকুমেন্টেশন', description: 'ওয়ার্ড প্রসেসিং, ফরম্যাটিং, টেবিল ও প্রিন্ট সেটআপ' },
  { name: 'MS Excel ও ডেটা এন্ট্রি', description: 'ফর্মুলা, ফাংশন, শিট ম্যানেজমেন্ট ও ডেটা বিশ্লেষণ' },
  { name: 'ইন্টারনেট ও সাইবার নিরাপত্তা', description: 'ব্রাউজিং, ই-মেইল, ক্লাউড ড্রাইভ ও অনলাইন নিরাপত্তা' },
  { name: 'ফ্রিল্যান্সিং ও মার্কেটপ্লেস', description: 'Fiverr, Upwork, ক্লায়েন্ট যোগাযোগ ও পেমেন্ট' },
  { name: 'ডিজিটাল মার্কেটিং ও গ্রাফিক্স', description: 'SEO, সোশ্যাল মিডিয়া, Canva ও ডিজাইন বেসিক' },
  { name: 'ইংরেজি ও যোগাযোগ দক্ষতা', description: 'বেসিক গ্রামার, বায়ার মেসেজ ও প্রপোজাল রাইটিং' },
  { name: 'টাইপিং দক্ষতা', description: 'বাংলা ও ইংরেজি দ্রুত ও নির্ভুল টাইপিং অনুশীলন' },
];

export interface Question {
  id: string;
  questionText: string;
  type: QuestionType;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  marks: number;
  timeLimitSec: number;
  difficulty: DifficultyLevel;
  category: string;
  language: 'bn' | 'en';
  targetLevels?: string[];
  levelDifficultyTags?: Record<string, DifficultyLevel>;
  typingText?: string;
  accuracyRequirement?: number;
  evaluationType: 'auto' | 'manual';
  enabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface AiGeneratedQuestionDraft {
  tempId: string;
  selected: boolean;
  questionText: string;
  type: QuestionType;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  expectedAnswer: string;
  typingText: string;
  accuracyRequirement: number;
  marks: number;
  timeLimitSec: number;
  difficulty: DifficultyLevel;
  category: string;
  language: 'bn' | 'en';
  targetLevels: string[];
  levelDifficultyTags: Record<string, DifficultyLevel>;
  rationale?: string;
  duplicateStatus?: 'none' | 'similar' | 'exact';
  similarToText?: string;
}

export interface QuestionKey {
  questionId: string;
  correctAnswer: string;
  expectedAnswer: string;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface QuestionWithKey extends Question {
  correctAnswer: string;
  expectedAnswer: string;
}

export interface Exam {
  id: string;
  title: string;
  description?: string;
  examDate: string;
  startTime: string;
  endTime: string;
  totalDurationMin: number;
  questionIds: string[];
  totalQuestions: number;
  totalMarks: number;
  passMarks: number;
  difficultyMode: ExamDifficultyMode;
  randomQuestionOrder: boolean;
  randomOptionOrder: boolean;
  negativeMarking: boolean;
  negativeMarkValue: number;
  strictSequential: boolean;
  maxAttempts: number;
  isActive: boolean;
  accessMode?: 'login_required' | 'guest_open';
  instructions: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface TypingStats {
  correctChars: number;
  incorrectChars: number;
  missingChars: number;
  extraChars: number;
  typedChars: number;
  accuracy: number;
  wpm: number;
}

export interface ExamAttempt {
  attemptId: string;
  examId: string;
  examTitle: string;
  applicantId: string;
  applicantName: string;
  normalizedMobile: string;
  ownerUid: string;
  isTestMode: boolean;
  status: AttemptStatus;
  questionOrder: string[];
  currentQuestionIndex: number;
  currentQuestionStartedAt?: Timestamp;
  startedAt?: Timestamp;
  lastHeartbeatAt?: Timestamp;
  submittedAt?: Timestamp | null;
  answeredCount: number;
  totalQuestions: number;
  totalMarks: number;
  tabSwitchCount: number;
  fullscreenExitCount: number;
  copyAttemptCount: number;
  refreshCount: number;
  totalViolations: number;
  connectionStatus: 'online' | 'reconnecting' | 'offline';
  rulesAccepted: boolean;
  otpVerified: boolean;
  evaluated: boolean;
  durationSec: number;
}

export interface AnswerDoc {
  id: string;
  attemptId: string;
  examId: string;
  questionId: string;
  questionType: QuestionType;
  applicantId: string;
  ownerUid: string;
  isTestMode: boolean;
  responseText: string;
  selectedOption: string;
  typingStats?: TypingStats | null;
  timeSpentSec: number;
  autoSaved: boolean;
  locked: boolean;
  savedAt?: Timestamp;
  awardedMarks?: number | null;
  isCorrect?: boolean | null;
  evaluatorComment: string;
  evaluatedBy: string;
}

export interface ResultDoc {
  attemptId: string;
  examId: string;
  examTitle: string;
  applicantId: string;
  applicantName: string;
  normalizedMobile: string;
  ownerUid: string;
  educationSummary?: string;
  latestEducation?: string;
  isTestMode: boolean;
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unansweredQuestions: number;
  objectiveMarks: number;
  writtenMarks: number;
  typingMarks: number;
  negativeDeduction: number;
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  passed: boolean;
  passMarks: number;
  durationSec: number;
  violationCount: number;
  typingWpm?: number;
  typingAccuracy?: number;
  manualReviewPending: boolean;
  selectionStatus: SelectionStatus;
  isPublished: boolean;
  evaluatedAt?: Timestamp;
  evaluatedBy: string;
  updatedAt?: Timestamp;
}

export interface ViolationLog {
  id: string;
  attemptId: string;
  examId: string;
  applicantId: string;
  applicantName?: string;
  normalizedMobile?: string;
  ownerUid: string;
  isTestMode: boolean;
  eventType: ViolationEventType;
  details: string;
  questionIndex: number;
  violationNumber: number;
  timestamp?: Timestamp;
}

export interface AuditLog {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadata?: string;
  timestamp?: Timestamp;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  organizationName: 'তথ্য ও যোগাযোগ প্রযুক্তি অধিদপ্তর',
  officeName: 'উপজেলা তথ্য ও যোগাযোগ প্রযুক্তি কার্যালয়',
  location: 'আখাউড়া, ব্রাহ্মণবাড়িয়া, বাংলাদেশ',
  programName: 'ফ্রিল্যান্সিং প্রশিক্ষণার্থী নিবন্ধন ও অনলাইন বাছাই পরীক্ষা',
  examTitle: 'ফ্রিল্যান্সিং প্রশিক্ষণ বাছাই পরীক্ষা — ২০২৬',
  examDate: '2026-12-20',
  defaultDurationMin: 30,
  defaultPassMarks: 40,
  maxAttempts: 1,
  maxViolations: 3,
  warningMessage1: 'সতর্কবার্তা! পরীক্ষার সময় অন্য ট্যাবে যাওয়া বা ফুলস্ক্রিন থেকে বের হওয়া নিষিদ্ধ।',
  warningMessage2: 'চূড়ান্ত সতর্কবার্তা! আরেকবার নিয়ম ভঙ্গ করলে আপনার পরীক্ষা স্বয়ংক্রিয়ভাবে জমা হয়ে যাবে।',
  autoSubmitPolicy: 'auto_submit',
  registrationOpen: true,
  examOpen: true,
  resultsPublished: false,
  otpRequired: true,
  logoUrl: '/src/assets/images/ict_office_emblem_1796728653886.jpg',
  contactPhone: '০১৭০০-০০০০০০',
  contactEmail: 'doict.akhaura@gmail.com',
  noticeText:
    'আখাউড়া উপজেলার আগ্রহী ও যোগ্য তরুণ-তরুণীদের ৩০ দিনব্যাপী সরকারি সহায়তাপুষ্ট ফ্রিল্যান্সিং প্রশিক্ষণে ভর্তির জন্য অনলাইনে নিবন্ধন চলছে। সঠিক তথ্য ও সচল মোবাইল নম্বর দিয়ে আবেদন সম্পন্ন করুন।',
};

export const BOOTSTRAPPED_ADMIN_EMAIL = 'shamimalam.doict@gmail.com';
export const HERO_IMAGE_PATH = '/src/assets/images/gov_ict_hero_1796728654468.jpg';
export const EMBLEM_IMAGE_PATH = '/src/assets/images/ict_office_emblem_1796728653886.jpg';

export const QUALIFICATION_OPTIONS = [
  'SSC / সমমান',
  'HSC / সমমান',
  'Honours / স্নাতক',
  'Masters / স্নাতকোত্তর',
  'অন্যান্য',
] as const;

export const DEVICE_OPTIONS = [
  'Laptop আছে',
  'Desktop আছে',
  'উভয়ই আছে',
  'কোনোটিই নেই',
] as const;

export const EXPERIENCE_OPTIONS = [
  'কোনো অভিজ্ঞতা নেই',
  'প্রাথমিক',
  'মাঝারি',
  'ভালো',
  'অত্যন্ত ভালো',
] as const;

export const TYPING_SPEED_OPTIONS = [
  '১০ WPM-এর কম',
  '১০–২০ WPM',
  '২০–৩০ WPM',
  '৩০–৪০ WPM',
  '৪০ WPM-এর বেশি',
] as const;

export const SKILL_QUESTIONS: { key: keyof ApplicantSkillsMap; label: string }[] = [
  { key: 'msWord', label: '৭. আপনি কি Microsoft Word ব্যবহার করতে পারেন?' },
  { key: 'msExcel', label: '৮. আপনি কি Microsoft Excel ব্যবহার করতে পারেন?' },
  { key: 'sendEmail', label: '৯. আপনি কি ই-মেইল পাঠাতে পারেন?' },
  { key: 'internetBrowsing', label: '১০. আপনি কি ইন্টারনেট ব্রাউজিং করতে পারেন?' },
  { key: 'googleDrive', label: '১১. আপনি কি Google Drive ব্যবহার করেছেন?' },
  { key: 'priorOnlineTraining', label: '১২. আপনি কি আগে কোনো অনলাইন প্রশিক্ষণ নিয়েছেন?' },
  { key: 'priorFreelancing', label: '১৩. আপনি কি আগে ফ্রিল্যান্সিং করেছেন?' },
  { key: 'knowMarketplaces', label: '১৪. Fiverr বা Upwork সম্পর্কে জানেন?' },
  {
    key: 'knowFreelancingFields',
    label: '১৫. আপনি কি Graphic Design, Digital Marketing, Web Design বা Data Entry সম্পর্কে জানেন?',
  },
];

export const COMMITMENT_QUESTIONS: { key: keyof ApplicantCommitmentMap; label: string }[] = [
  { key: 'full30Days', label: '১. আপনি কি টানা ৩০ দিন প্রশিক্ষণে অংশগ্রহণ করতে পারবেন?' },
  { key: 'punctualDaily', label: '২. প্রতিদিন নির্ধারিত সময়ে উপস্থিত থাকতে পারবেন?' },
  { key: 'regularPractice', label: '৩. নিয়মিত অনুশীলন করতে পারবেন?' },
  { key: 'fourToSixHours', label: '৪. প্রশিক্ষণের জন্য প্রতিদিন কমপক্ষে ৪–৬ ঘণ্টা সময় দিতে পারবেন?' },
  { key: 'regularClassPledge', label: '৫. প্রশিক্ষণ চলাকালে নিয়মিত ক্লাসে উপস্থিত থাকার অঙ্গীকার করছেন?' },
  { key: 'useOwnComputer', label: '৬. নিজের Laptop/Computer ব্যবহার করতে পারবেন?' },
  { key: 'continueFreelancing', label: '৭. প্রশিক্ষণ শেষে ফ্রিল্যান্সিং বিষয়ে কাজ চালিয়ে যাওয়ার আগ্রহ আছে?' },
];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'বহুনির্বাচনী (MCQ)',
  true_false: 'সত্য / মিথ্যা',
  fill_blank: 'শূন্যস্থান পূরণ',
  short_answer: 'সংক্ষিপ্ত লিখিত প্রশ্ন',
  english_typing: 'ইংরেজি টাইপিং টেস্ট',
  bangla_typing: 'বাংলা টাইপিং টেস্ট',
};

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  easy: 'সহজ',
  medium: 'মধ্যম',
  hard: 'কঠিন',
};

export const APPLICANT_STATUS_LABELS: Record<ApplicantStatus, string> = {
  pending: 'নতুন / অপেক্ষমাণ',
  approved: 'অনুমোদিত',
  shortlisted: 'সংক্ষিপ্ত তালিকাভুক্ত',
  rejected: 'বাতিল',
  selected: 'নির্বাচিত',
};

export const ATTEMPT_STATUS_LABELS: Record<AttemptStatus, string> = {
  in_progress: 'চলমান',
  warning: 'সতর্কতা',
  submitted: 'সম্পন্ন (জমাকৃত)',
  auto_submitted: 'স্বয়ংক্রিয় জমা',
  disqualified: 'অযোগ্য ঘোষিত',
};

export const SELECTION_STATUS_LABELS: Record<SelectionStatus, string> = {
  pending: 'অপেক্ষমাণ',
  selected: 'নির্বাচিত',
  waiting: 'অপেক্ষমাণ তালিকা',
  not_selected: 'অনির্বাচিত',
};

// ==================== REGISTRATION FORM BUILDER & SCORING ====================

export type FormThemePreset = 'navy' | 'emerald' | 'teal' | 'slate' | 'indigo' | 'crimson';
export type FormLayoutStyle = 'single_page' | 'stepped';
export type FormHeaderStyle = 'clean' | 'banner' | 'centered';
export type FormCardStyle = 'bordered' | 'elevated' | 'flat';
export type FormSpacing = 'comfortable' | 'compact';

export type FormSectionId = 'personal' | 'education' | 'skills' | 'commitment' | 'additional';

export interface FormDesignConfig {
  formTitle: string;
  formSubtitle: string;
  declarationText: string;
  submitButtonText: string;
  themePreset: FormThemePreset;
  layoutStyle: FormLayoutStyle;
  columns: 1 | 2;
  headerStyle: FormHeaderStyle;
  cardStyle: FormCardStyle;
  spacing: FormSpacing;
  showLogo: boolean;
  showSectionNumbers: boolean;
}

export interface FormSectionConfig {
  id: FormSectionId;
  title: string;
  subtitle: string;
  visible: boolean;
}

export type BuiltInFieldKey =
  | 'photo'
  | 'fullName'
  | 'fatherName'
  | 'motherName'
  | 'dateOfBirth'
  | 'gender'
  | 'mobile'
  | 'altMobile'
  | 'email'
  | 'upazila'
  | 'district'
  | 'nidOrBirthReg'
  | 'presentAddress'
  | 'permanentAddress'
  | 'qualifications'
  | 'latestEducation'
  | 'institutionName'
  | 'passingYear'
  | 'groupOrDept'
  | 'gpa'
  | 'deviceOwnership'
  | 'regularComputerUse'
  | 'computerExperience'
  | 'banglaTyping'
  | 'englishTyping'
  | 'englishTypingSpeed'
  | 'skill_msWord'
  | 'skill_msExcel'
  | 'skill_sendEmail'
  | 'skill_internetBrowsing'
  | 'skill_googleDrive'
  | 'skill_priorOnlineTraining'
  | 'skill_priorFreelancing'
  | 'skill_knowMarketplaces'
  | 'skill_knowFreelancingFields'
  | 'commit_full30Days'
  | 'commit_punctualDaily'
  | 'commit_regularPractice'
  | 'commit_fourToSixHours'
  | 'commit_regularClassPledge'
  | 'commit_useOwnComputer'
  | 'commit_continueFreelancing'
  | 'motivation'
  | 'aboutSelf'
  | 'specialSkills';

export interface BuiltInFieldConfig {
  key: BuiltInFieldKey;
  section: FormSectionId;
  label: string;
  placeholder?: string;
  helpText?: string;
  visible: boolean;
  required: boolean;
  locked?: boolean;
  colSpan?: 1 | 2;
}

export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'select'
  | 'radio'
  | 'yes_no';

export interface CustomFieldDef {
  id: string;
  section: FormSectionId;
  label: string;
  placeholder: string;
  helpText: string;
  type: CustomFieldType;
  options: string[];
  visible: boolean;
  required: boolean;
  colSpan: 1 | 2;
}

export interface RegistrationFormConfig {
  version: number;
  design: FormDesignConfig;
  sectionOrder: FormSectionId[];
  sections: Record<FormSectionId, FormSectionConfig>;
  fields: Record<BuiltInFieldKey, BuiltInFieldConfig>;
  customFields: CustomFieldDef[];
}

export type EducationScoringMode = 'highest' | 'sum';
export type TypingScoringMode = 'separate' | 'any';

export interface RegistrationScoringConfig {
  version: number;
  enabled: boolean;
  passThreshold: number;
  educationMode: EducationScoringMode;
  educationPoints: Record<string, number>;
  devicePoints: Record<string, number>;
  regularUsePoints: Record<string, number>;
  experiencePoints: Record<string, number>;
  typingMode: TypingScoringMode;
  typingAnyPoints: number;
  banglaTypingPoints: Record<string, number>;
  englishTypingPoints: Record<string, number>;
  typingSpeedPoints: Record<string, number>;
  genderPoints: Record<string, number>;
  skillPoints: Record<keyof ApplicantSkillsMap, Record<TriSkillOption, number>>;
  commitmentPoints: Record<keyof ApplicantCommitmentMap, Record<YesNoOption, number>>;
  filledBonusPoints: {
    photo: number;
    nidOrBirthReg: number;
    email: number;
    gpa: number;
    specialSkills: number;
    motivation: number;
  };
  customFieldOptionPoints: Record<string, Record<string, number>>;
  customFieldFilledPoints: Record<string, number>;
}

export interface ScoreBreakdownItem {
  category: string;
  label: string;
  value: string;
  points: number;
}

export interface CalculatedApplicantScore {
  total: number;
  maxPossible: number;
  meetsThreshold: boolean;
  breakdown: ScoreBreakdownItem[];
}

export interface RegistrationFormRecord {
  id: string;
  title: string;
  description: string;
  isActive: boolean;
  isDefault: boolean;
  acceptingResponses: boolean;
  version: number;
  config: RegistrationFormConfig;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  updatedBy: string;
}
