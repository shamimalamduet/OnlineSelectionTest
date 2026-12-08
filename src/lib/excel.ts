import ExcelJS from 'exceljs';
import type {
  Applicant,
  QuestionWithKey,
  RegistrationFormConfig,
  RegistrationScoringConfig,
  ResultDoc,
} from '../types';
import {
  APPLICANT_STATUS_LABELS,
  COMMITMENT_QUESTIONS,
  DIFFICULTY_LABELS,
  QUESTION_CLASS_LEVELS,
  QUESTION_CLASS_SHORT_LABELS,
  QUESTION_TYPE_LABELS,
  SELECTION_STATUS_LABELS,
  SKILL_QUESTIONS,
} from '../types';
import { calculateApplicantScore } from './formConfig';
import { formatDurationSec, formatTimestampBn } from './utils';

export interface ParsedSpreadsheet {
  sheetNames: string[];
  sheets: Record<string, string[][]>;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 Bengali & multiline quoted values.
 */
function parseCsvText(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function cellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val instanceof Date) return val.toISOString().split('T')[0];
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
  }
  return String(val).trim();
}

/**
 * Reads an uploaded .xlsx or .csv file into raw sheet matrices so the Admin can
 * interactively map ANY column to Question, Options, Correct Answer, Marks, Timer, etc.
 */
export async function parseUploadedSpreadsheet(file: File): Promise<ParsedSpreadsheet> {
  const nameLower = file.name.toLowerCase();
  if (nameLower.endsWith('.csv')) {
    const text = await file.text();
    const matrix = parseCsvText(text);
    return {
      sheetNames: ['CSV Sheet'],
      sheets: { 'CSV Sheet': matrix },
    };
  }

  if (nameLower.endsWith('.xls') && !nameLower.endsWith('.xlsx')) {
    throw new Error(
      'পুরোনো .xls ফরম্যাটের পরিবর্তে অনুগ্রহ করে ফাইলটি Microsoft Excel বা Google Sheets থেকে .xlsx অথবা .csv ফরম্যাটে সেভ করে আপলোড করুন।'
    );
  }

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheetNames: string[] = [];
  const sheets: Record<string, string[][]> = {};

  workbook.eachSheet((ws) => {
    const matrix: string[][] = [];
    let maxCols = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      maxCols = Math.max(maxCols, row.cellCount);
    });
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= maxCols; c++) {
        cells.push(cellValueToString(row.getCell(c).value));
      }
      if (cells.some((c) => c !== '')) {
        matrix.push(cells);
      }
    });
    if (matrix.length > 0) {
      sheetNames.push(ws.name);
      sheets[ws.name] = matrix;
    }
  });

  if (sheetNames.length === 0) {
    throw new Error('আপলোডকৃত এক্সেল ফাইলে কোনো তথ্য পাওয়া যায়নি।');
  }

  return { sheetNames, sheets };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F294A' },
    };
    cell.font = {
      bold: true,
      color: { argb: 'FFFFFFFF' },
      size: 11,
      name: 'Calibri',
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

export async function downloadSampleQuestionTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Questions Template');

  ws.columns = [
    { header: 'Question', key: 'question', width: 42 },
    { header: 'Question Type', key: 'type', width: 18 },
    { header: 'Option A', key: 'a', width: 22 },
    { header: 'Option B', key: 'b', width: 22 },
    { header: 'Option C', key: 'c', width: 22 },
    { header: 'Option D', key: 'd', width: 22 },
    { header: 'Correct Answer', key: 'ans', width: 24 },
    { header: 'Marks', key: 'marks', width: 10 },
    { header: 'Time Limit', key: 'time', width: 14 },
    { header: 'Difficulty', key: 'diff', width: 14 },
    { header: 'Category', key: 'cat', width: 20 },
    { header: 'Typing Text', key: 'typing', width: 38 },
  ];

  styleHeaderRow(ws.getRow(1));

  ws.addRows([
    {
      question: 'কম্পিউটারের মস্তিষ্ক (Brain) বলা হয় কোনটিকে?',
      type: 'mcq',
      a: 'RAM',
      b: 'CPU',
      c: 'Hard Disk',
      d: 'Monitor',
      ans: 'B',
      marks: 1,
      time: 30,
      diff: 'easy',
      cat: 'কম্পিউটার মৌলিক',
      typing: '',
    },
    {
      question: 'HTTP-এর পূর্ণরূপ কী?',
      type: 'mcq',
      a: 'Hyper Text Transfer Protocol',
      b: 'High Tech Transmission Program',
      c: 'Hyperlink Tracking Process',
      d: 'Home Tool Transfer Protocol',
      ans: 'A',
      marks: 2,
      time: 40,
      diff: 'medium',
      cat: 'ইন্টারনেট ও নেটওয়ার্কিং',
      typing: '',
    },
    {
      question: 'Fiverr এবং Upwork জনপ্রিয় আন্তর্জাতিক ফ্রিল্যান্সিং মার্কেটপ্লেস।',
      type: 'true_false',
      a: 'সত্য',
      b: 'মিথ্যা',
      c: '',
      d: '',
      ans: 'true',
      marks: 1,
      time: 25,
      diff: 'easy',
      cat: 'ফ্রিল্যান্সিং ধারণা',
      typing: '',
    },
    {
      question: 'Microsoft Excel ফাইলের ডিফল্ট এক্সটেনশন হলো ______।',
      type: 'fill_blank',
      a: '',
      b: '',
      c: '',
      d: '',
      ans: '.xlsx|xlsx',
      marks: 2,
      time: 45,
      diff: 'medium',
      cat: 'এমএস অফিস',
      typing: '',
    },
    {
      question: 'ফ্রিল্যান্সিং শুরু করার জন্য একজন শিক্ষার্থীর কী কী মৌলিক দক্ষতা প্রয়োজন? সংক্ষেপে লিখুন।',
      type: 'short_answer',
      a: '',
      b: '',
      c: '',
      d: '',
      ans: 'কম্পিউটার দক্ষতা, ইংরেজি যোগাযোগ, নির্দিষ্ট কারিগরি দক্ষতা ও সময়নিষ্ঠা',
      marks: 5,
      time: 120,
      diff: 'hard',
      cat: 'ফ্রিল্যান্সিং ধারণা',
      typing: '',
    },
    {
      question: 'নিচের ইংরেজি অনুচ্ছেদটি নির্ভুলভাবে টাইপ করুন:',
      type: 'english_typing',
      a: '',
      b: '',
      c: '',
      d: '',
      ans: '80',
      marks: 10,
      time: 90,
      diff: 'medium',
      cat: 'ইংরেজি টাইপিং',
      typing: 'Digital freelancing empowers skilled youth to work with global clients from home.',
    },
    {
      question: 'নিচের বাংলা অনুচ্ছেদটি নির্ভুলভাবে টাইপ করুন:',
      type: 'bangla_typing',
      a: '',
      b: '',
      c: '',
      d: '',
      ans: '75',
      marks: 10,
      time: 120,
      diff: 'medium',
      cat: 'বাংলা টাইপিং',
      typing: 'দক্ষতা অর্জন ও নিয়মিত অনুশীলনের মাধ্যমে ফ্রিল্যান্সিংয়ে সফল হওয়া সম্ভব।',
    },
  ]);

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'question_import_sample_template.xlsx'
  );
}

export async function exportQuestionsToExcel(questions: QuestionWithKey[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Question Bank');

  ws.columns = [
    { header: 'ক্রম', key: 'sn', width: 7 },
    { header: 'প্রশ্ন (Question)', key: 'q', width: 45 },
    { header: 'ধরন (Type)', key: 'type', width: 20 },
    { header: 'অপশন A', key: 'a', width: 22 },
    { header: 'অপশন B', key: 'b', width: 22 },
    { header: 'অপশন C', key: 'c', width: 22 },
    { header: 'অপশন D', key: 'd', width: 22 },
    { header: 'সঠিক উত্তর', key: 'ans', width: 24 },
    { header: 'প্রত্যাশিত উত্তর', key: 'exp', width: 28 },
    { header: 'নম্বর', key: 'marks', width: 10 },
    { header: 'সময় (সে.)', key: 'time', width: 12 },
    { header: 'কাঠিন্য', key: 'diff', width: 12 },
    { header: 'শ্রেণি অনুযায়ী কাঠিন্য', key: 'levelDiff', width: 34 },
    { header: 'ক্যাটাগরি', key: 'cat', width: 20 },
    { header: 'টাইপিং টেক্সট', key: 'typing', width: 35 },
    { header: 'অবস্থা', key: 'status', width: 12 },
  ];
  styleHeaderRow(ws.getRow(1));

  questions.forEach((item, i) => {
    const levelDiffStr = item.levelDifficultyTags
      ? QUESTION_CLASS_LEVELS.filter((l) => item.levelDifficultyTags?.[l])
          .map(
            (l) =>
              `${QUESTION_CLASS_SHORT_LABELS[l]}: ${
                DIFFICULTY_LABELS[item.levelDifficultyTags![l]] || item.levelDifficultyTags![l]
              }`
          )
          .join(' | ')
      : '';
    ws.addRow({
      sn: i + 1,
      q: item.questionText,
      type: QUESTION_TYPE_LABELS[item.type] || item.type,
      a: item.optionA || '',
      b: item.optionB || '',
      c: item.optionC || '',
      d: item.optionD || '',
      ans: item.correctAnswer || '',
      exp: item.expectedAnswer || '',
      marks: item.marks,
      time: item.timeLimitSec,
      diff: DIFFICULTY_LABELS[item.difficulty] || item.difficulty,
      levelDiff: levelDiffStr,
      cat: item.category,
      typing: item.typingText || '',
      status: item.enabled ? 'সক্রিয়' : 'নিষ্ক্রিয়',
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `question_bank_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportApplicantsToExcel(
  applicants: Applicant[],
  options?: {
    formConfig?: RegistrationFormConfig;
    scoringConfig?: RegistrationScoringConfig;
  }
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('আবেদনকারী তালিকা');
  const formCfg = options?.formConfig;
  const scoringCfg = options?.scoringConfig;
  const includeScore = Boolean(scoringCfg?.enabled && formCfg);
  const customFields = formCfg?.customFields || [];

  ws.columns = [
    { header: 'ক্রম', key: 'sn', width: 6 },
    { header: 'আবেদন আইডি', key: 'id', width: 18 },
    { header: 'পূর্ণ নাম', key: 'name', width: 24 },
    ...(includeScore
      ? [
          { header: 'স্ক্রিনিং স্কোর', key: 'score', width: 14 },
          { header: 'সর্বোচ্চ স্কোর', key: 'maxScore', width: 13 },
          { header: 'স্কোর বিভাজন', key: 'scoreDetail', width: 36 },
        ]
      : []),
    { header: 'পিতার নাম', key: 'father', width: 22 },
    { header: 'মাতার নাম', key: 'mother', width: 22 },
    { header: 'জন্ম তারিখ', key: 'dob', width: 14 },
    { header: 'লিঙ্গ', key: 'gender', width: 10 },
    { header: 'মোবাইল নম্বর', key: 'mobile', width: 15 },
    { header: 'বিকল্প মোবাইল', key: 'altMobile', width: 15 },
    { header: 'ই-মেইল', key: 'email', width: 24 },
    { header: 'উপজেলা', key: 'upazila', width: 16 },
    { header: 'জেলা', key: 'district', width: 16 },
    { header: 'বর্তমান ঠিকানা', key: 'present', width: 28 },
    { header: 'স্থায়ী ঠিকানা', key: 'permanent', width: 28 },
    { header: 'NID / জন্মনিবন্ধন', key: 'nid', width: 20 },
    { header: 'শিক্ষাগত যোগ্যতা (সকল)', key: 'quals', width: 28 },
    { header: 'সর্বশেষ যোগ্যতা', key: 'latestEdu', width: 18 },
    { header: 'শিক্ষা প্রতিষ্ঠান', key: 'inst', width: 26 },
    { header: 'পাসের সাল', key: 'year', width: 12 },
    { header: 'বিভাগ/গ্রুপ', key: 'dept', width: 16 },
    { header: 'GPA/ফলাফল', key: 'gpa', width: 12 },
    { header: 'কম্পিউটার/ল্যাপটপ', key: 'device', width: 18 },
    { header: 'নিয়মিত ব্যবহার', key: 'regUse', width: 14 },
    { header: 'অভিজ্ঞতা', key: 'exp', width: 16 },
    { header: 'বাংলা টাইপিং', key: 'bnType', width: 12 },
    { header: 'ইংরেজি টাইপিং', key: 'enType', width: 12 },
    { header: 'টাইপিং গতি', key: 'speed', width: 16 },
    ...SKILL_QUESTIONS.map((sq) => ({ header: sq.label, key: `sk_${sq.key}`, width: 18 })),
    ...COMMITMENT_QUESTIONS.map((cq) => ({ header: cq.label, key: `cm_${cq.key}`, width: 16 })),
    ...customFields.map((cf) => ({ header: cf.label, key: `cf_${cf.id}`, width: 22 })),
    { header: 'অবস্থা', key: 'status', width: 16 },
    { header: 'আবেদনের তারিখ', key: 'createdAt', width: 20 },
  ];

  styleHeaderRow(ws.getRow(1));

  applicants.forEach((a, i) => {
    const calc =
      includeScore && scoringCfg && formCfg
        ? calculateApplicantScore(a, scoringCfg, formCfg)
        : null;
    const row: Record<string, string | number> = {
      sn: i + 1,
      id: a.applicantId,
      name: a.fullName,
      father: a.fatherName,
      mother: a.motherName,
      dob: a.dateOfBirth,
      gender: a.gender,
      mobile: a.normalizedMobile,
      altMobile: a.altMobile || '',
      email: a.email || '',
      upazila: a.upazila,
      district: a.district,
      present: a.presentAddress,
      permanent: a.permanentAddress,
      nid: a.nidOrBirthReg || '',
      quals: (a.qualifications || []).join(', '),
      latestEdu: a.latestEducation,
      inst: a.institutionName,
      year: a.passingYear,
      dept: a.groupOrDept || '',
      gpa: a.gpa || '',
      device: a.deviceOwnership,
      regUse: a.regularComputerUse,
      exp: a.computerExperience,
      bnType: a.banglaTyping,
      enType: a.englishTyping,
      speed: a.englishTypingSpeed,
      status: APPLICANT_STATUS_LABELS[a.status] || a.status,
      createdAt: formatTimestampBn(a.createdAt),
    };
    if (calc) {
      row.score = calc.total;
      row.maxScore = calc.maxPossible;
      row.scoreDetail = calc.breakdown
        .map((b) => `${b.value} (+${b.points})`)
        .join(', ');
    }
    SKILL_QUESTIONS.forEach((sq) => {
      row[`sk_${sq.key}`] = a.skills?.[sq.key] || '';
    });
    COMMITMENT_QUESTIONS.forEach((cq) => {
      row[`cm_${cq.key}`] = a.commitment?.[cq.key] || '';
    });
    customFields.forEach((cf) => {
      row[`cf_${cf.id}`] = a.customFields?.[cf.id] || '';
    });
    ws.addRow(row);
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: ws.columnCount },
  };

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `applicants_akhaura_ict_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportResultsToExcel(
  results: ResultDoc[],
  applicantsMap: Map<string, Applicant>
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ফলাফল ও মেধাতালিকা');

  ws.columns = [
    { header: 'মেধাক্রম', key: 'rank', width: 9 },
    { header: 'আবেদন আইডি', key: 'id', width: 18 },
    { header: 'পরীক্ষার্থীর নাম', key: 'name', width: 24 },
    { header: 'পিতার নাম', key: 'father', width: 20 },
    { header: 'মোবাইল নম্বর', key: 'mobile', width: 15 },
    { header: 'ই-মেইল', key: 'email', width: 22 },
    { header: 'উপজেলা', key: 'upazila', width: 15 },
    { header: 'শিক্ষাগত যোগ্যতা', key: 'edu', width: 24 },
    { header: 'ল্যাপটপ/কম্পিউটার', key: 'device', width: 16 },
    { header: 'কম্পিউটার অভিজ্ঞতা', key: 'exp', width: 16 },
    { header: 'পরীক্ষার নাম', key: 'exam', width: 26 },
    { header: 'মোট প্রশ্ন', key: 'tq', width: 10 },
    { header: 'সঠিক উত্তর', key: 'ca', width: 11 },
    { header: 'ভুল উত্তর', key: 'ia', width: 10 },
    { header: 'অনুত্তরিত', key: 'ua', width: 10 },
    { header: 'নৈর্ব্যক্তিক নম্বর', key: 'obj', width: 14 },
    { header: 'লিখিত নম্বর', key: 'wr', width: 12 },
    { header: 'টাইপিং নম্বর', key: 'typ', width: 12 },
    { header: 'নেগেটিভ কর্তন', key: 'neg', width: 13 },
    { header: 'মোট নম্বর', key: 'tot', width: 11 },
    { header: 'প্রাপ্ত নম্বর', key: 'obt', width: 12 },
    { header: 'শতকরা (%)', key: 'pct', width: 12 },
    { header: 'পাস / ফেল', key: 'pf', width: 11 },
    { header: 'টাইপিং গতি (WPM)', key: 'wpm', width: 15 },
    { header: 'টাইপিং নির্ভুলতা (%)', key: 'acc', width: 17 },
    { header: 'পরীক্ষার সময়', key: 'dur', width: 14 },
    { header: 'নিয়ম ভঙ্গ', key: 'vio', width: 11 },
    { header: 'নির্বাচন অবস্থা', key: 'sel', width: 16 },
    { header: 'প্রকাশিত?', key: 'pub', width: 11 },
  ];

  styleHeaderRow(ws.getRow(1));

  results.forEach((r, idx) => {
    const app = applicantsMap.get(r.applicantId);
    ws.addRow({
      rank: idx + 1,
      id: r.applicantId,
      name: r.applicantName,
      father: app?.fatherName || '',
      mobile: r.normalizedMobile,
      email: app?.email || '',
      upazila: app?.upazila || '',
      edu: r.educationSummary || app?.qualifications?.join(', ') || r.latestEducation || '',
      device: app?.deviceOwnership || '',
      exp: app?.computerExperience || '',
      exam: r.examTitle,
      tq: r.totalQuestions,
      ca: r.correctAnswers,
      ia: r.incorrectAnswers,
      ua: r.unansweredQuestions,
      obj: r.objectiveMarks,
      wr: r.writtenMarks,
      typ: r.typingMarks,
      neg: r.negativeDeduction,
      tot: r.totalMarks,
      obt: r.obtainedMarks,
      pct: `${r.percentage}%`,
      pf: r.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ',
      wpm: r.typingWpm ?? 0,
      acc: `${r.typingAccuracy ?? 0}%`,
      dur: formatDurationSec(r.durationSec),
      vio: r.violationCount,
      sel: SELECTION_STATUS_LABELS[r.selectionStatus] || r.selectionStatus,
      pub: r.isPublished ? 'হ্যাঁ' : 'না',
    });
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: ws.columnCount },
  };

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `exam_results_akhaura_ict_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportResultsToCsv(results: ResultDoc[]) {
  const headers = [
    'মেধাক্রম',
    'আবেদন আইডি',
    'নাম',
    'মোবাইল',
    'শিক্ষাগত যোগ্যতা',
    'মোট প্রশ্ন',
    'সঠিক',
    'ভুল',
    'অনুত্তরিত',
    'লিখিত নম্বর',
    'টাইপিং নম্বর',
    'প্রাপ্ত নম্বর',
    'মোট নম্বর',
    'শতকরা (%)',
    'ফলাফল',
    'টাইপিং WPM',
    'টাইপিং নির্ভুলতা (%)',
    'সময়',
    'নিয়ম ভঙ্গ',
    'নির্বাচন অবস্থা',
  ];

  const escapeCsv = (val: string | number) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [
    headers.map(escapeCsv).join(','),
    ...results.map((r, idx) =>
      [
        idx + 1,
        r.applicantId,
        r.applicantName,
        r.normalizedMobile,
        r.educationSummary || r.latestEducation || '',
        r.totalQuestions,
        r.correctAnswers,
        r.incorrectAnswers,
        r.unansweredQuestions,
        r.writtenMarks,
        r.typingMarks,
        r.obtainedMarks,
        r.totalMarks,
        r.percentage,
        r.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ',
        r.typingWpm ?? 0,
        r.typingAccuracy ?? 0,
        formatDurationSec(r.durationSec),
        r.violationCount,
        SELECTION_STATUS_LABELS[r.selectionStatus] || r.selectionStatus,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerBlobDownload(blob, `exam_results_${new Date().toISOString().slice(0, 10)}.csv`);
}
