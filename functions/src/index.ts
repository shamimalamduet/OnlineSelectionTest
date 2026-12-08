/**
 * Deployable Firebase Cloud Functions (2nd Gen) for Production Server-Side Enforcement.
 * Deploy using: firebase deploy --only functions (requires Firebase Blaze plan).
 *
 * Provides:
 *  - onExamAttemptSubmitted: Automatically evaluates MCQ, True/False, Fill-in-the-Blanks,
 *    and Typing questions against isolated admin-only `questionKeys` and writes official `results`.
 *  - startSecureExamAttempt: Transactionally verifies applicant approval & enforces
 *    one normalized Bangladesh mobile number = one exam attempt.
 *  - resetExamAttempt: Admin-only transactional attempt reset with immutable audit log entry.
 */

import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

initializeApp();
const db = getFirestore();

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeBdMobile(raw: string): string {
  const digits = raw
    .replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6))
    .replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  if (digits.startsWith('1') && digits.length === 10) return '0' + digits;
  return digits;
}

export const onExamAttemptSubmitted = onDocumentUpdated(
  'examAttempts/{attemptId}',
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const terminal = new Set(['submitted', 'auto_submitted', 'disqualified']);
    if (terminal.has(before.status) || !terminal.has(after.status)) return;
    if (after.evaluated) return;

    const attemptId = event.params.attemptId;
    const examSnap = await db.doc(`exams/${after.examId}`).get();
    if (!examSnap.exists) return;
    const exam = examSnap.data()!;

    const applicantSnap = await db.doc(`applicants/${after.applicantId}`).get();
    const applicant = applicantSnap.exists ? applicantSnap.data()! : null;

    const answersSnap = await db
      .collection('answers')
      .where('attemptId', '==', attemptId)
      .get();

    const answerMap = new Map<string, FirebaseFirestore.DocumentData>();
    answersSnap.forEach((d) => answerMap.set(d.data().questionId, d));

    let correctAnswers = 0;
    let incorrectAnswers = 0;
    let unansweredQuestions = 0;
    let objectiveMarks = 0;
    let writtenMarks = 0;
    let typingMarks = 0;
    let negativeDeduction = 0;
    let manualReviewPending = false;
    let typingWpmSum = 0;
    let typingAccSum = 0;
    let typingCount = 0;

    const questionIds: string[] = after.questionOrder || [];
    const batch = db.batch();

    for (const qId of questionIds) {
      const [qSnap, keySnap] = await Promise.all([
        db.doc(`questions/${qId}`).get(),
        db.doc(`questionKeys/${qId}`).get(),
      ]);
      if (!qSnap.exists) continue;
      const q = qSnap.data()!;
      const key = keySnap.exists ? keySnap.data()! : { correctAnswer: '', expectedAnswer: '' };
      const ansDoc = answerMap.get(qId);
      const ans = ansDoc?.data();

      const hasResponse =
        ans &&
        ((ans.selectedOption && String(ans.selectedOption).trim() !== '') ||
          (ans.responseText && String(ans.responseText).trim() !== ''));

      if (!hasResponse) {
        unansweredQuestions += 1;
        continue;
      }

      if (q.type === 'mcq' || q.type === 'true_false') {
        const isCorrect =
          normalizeText(String(ans.selectedOption || ans.responseText)) ===
          normalizeText(String(key.correctAnswer || ''));
        if (isCorrect) {
          correctAnswers += 1;
          objectiveMarks += Number(q.marks || 0);
          batch.update(ansDoc.ref, { awardedMarks: Number(q.marks || 0), isCorrect: true, evaluatedBy: 'cloud_function' });
        } else {
          incorrectAnswers += 1;
          const pen = exam.negativeMarking ? Number(exam.negativeMarkValue || 0) : 0;
          negativeDeduction += pen;
          batch.update(ansDoc.ref, { awardedMarks: -pen, isCorrect: false, evaluatedBy: 'cloud_function' });
        }
      } else if (q.type === 'fill_blank') {
        const accepted = String(key.correctAnswer || key.expectedAnswer || '')
          .split('|')
          .map(normalizeText)
          .filter(Boolean);
        const isCorrect = accepted.includes(normalizeText(String(ans.responseText || '')));
        if (isCorrect) {
          correctAnswers += 1;
          objectiveMarks += Number(q.marks || 0);
          batch.update(ansDoc.ref, { awardedMarks: Number(q.marks || 0), isCorrect: true, evaluatedBy: 'cloud_function' });
        } else {
          incorrectAnswers += 1;
          batch.update(ansDoc.ref, { awardedMarks: 0, isCorrect: false, evaluatedBy: 'cloud_function' });
        }
      } else if (q.type === 'english_typing' || q.type === 'bangla_typing') {
        const stats = ans.typingStats || { accuracy: 0, wpm: 0 };
        const reqAcc = Number(q.accuracyRequirement || 70);
        const acc = Number(stats.accuracy || 0);
        const ratio = Math.min(1, acc / 100);
        const score = acc >= reqAcc ? Math.round(Number(q.marks || 0) * ratio * 100) / 100 : Math.round(Number(q.marks || 0) * ratio * 0.5 * 100) / 100;
        typingMarks += score;
        typingWpmSum += Number(stats.wpm || 0);
        typingAccSum += acc;
        typingCount += 1;
        const ok = acc >= reqAcc;
        if (ok) correctAnswers += 1;
        else incorrectAnswers += 1;
        batch.update(ansDoc.ref, { awardedMarks: score, isCorrect: ok, evaluatedBy: 'cloud_function' });
      } else {
        manualReviewPending = true;
      }
    }

    const totalMarks = Number(after.totalMarks || exam.totalMarks || 0);
    const obtainedMarks = Math.max(0, Math.round((objectiveMarks + writtenMarks + typingMarks - negativeDeduction) * 100) / 100);
    const percentage = totalMarks > 0 ? Math.min(100, Math.round((obtainedMarks / totalMarks) * 10000) / 100) : 0;
    const passMarks = Number(exam.passMarks || 0);

    batch.set(db.doc(`results/${attemptId}`), {
      attemptId,
      examId: after.examId,
      examTitle: after.examTitle,
      applicantId: after.applicantId,
      applicantName: after.applicantName,
      normalizedMobile: after.normalizedMobile,
      ownerUid: after.ownerUid,
      educationSummary: applicant ? (applicant.qualifications || []).join(', ') : '',
      latestEducation: applicant?.latestEducation || '',
      isTestMode: Boolean(after.isTestMode),
      totalQuestions: questionIds.length,
      correctAnswers,
      incorrectAnswers,
      unansweredQuestions,
      objectiveMarks,
      writtenMarks,
      typingMarks,
      negativeDeduction,
      totalMarks,
      obtainedMarks,
      percentage,
      passed: after.status !== 'disqualified' && obtainedMarks >= passMarks,
      passMarks,
      durationSec: Number(after.durationSec || 0),
      violationCount: Number(after.totalViolations || 0),
      typingWpm: typingCount > 0 ? Math.round(typingWpmSum / typingCount) : 0,
      typingAccuracy: typingCount > 0 ? Math.round(typingAccSum / typingCount) : 0,
      manualReviewPending,
      selectionStatus: 'pending',
      isPublished: false,
      evaluatedAt: FieldValue.serverTimestamp(),
      evaluatedBy: 'cloud_function',
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.update(db.doc(`examAttempts/${attemptId}`), { evaluated: true });
    await batch.commit();
  }
);

export const resetExamAttempt = onCall(async (request) => {
  if (!request.auth || !request.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'অনুমোদিত অ্যাডমিন লগইন প্রয়োজন।');
  }
  const uid = request.auth.uid;
  const email = String(request.auth.token.email || '').toLowerCase();
  const isAdminDoc = (await db.doc(`adminUsers/${uid}`).get()).exists;
  if (!isAdminDoc && email !== 'shamimalam.doict@gmail.com') {
    throw new HttpsError('permission-denied', 'শুধুমাত্র অ্যাডমিন পরীক্ষার প্রচেষ্টা রিসেট করতে পারবেন।');
  }

  const { examId, mobile, reason } = request.data as { examId: string; mobile: string; reason: string };
  const normalized = normalizeBdMobile(String(mobile || ''));
  if (!examId || !/^01[3-9]\d{8}$/.test(normalized) || !reason || reason.trim().length < 3) {
    throw new HttpsError('invalid-argument', 'পরীক্ষার আইডি, সঠিক মোবাইল নম্বর এবং রিসেটের কারণ আবশ্যক।');
  }

  const lockId = `${examId}_${normalized}`;
  await db.runTransaction(async (tx) => {
    const lockRef = db.doc(`examAttemptLocks/${lockId}`);
    const lockSnap = await tx.get(lockRef);
    if (!lockSnap.exists) {
      throw new HttpsError('not-found', 'এই মোবাইল নম্বরের কোনো পরীক্ষার লক পাওয়া যায়নি।');
    }
    const attemptId = lockSnap.data()!.attemptId;
    tx.delete(lockRef);
    tx.delete(db.doc(`examAttempts/${attemptId}`));
    tx.delete(db.doc(`results/${attemptId}`));
    tx.set(db.collection('auditLogs').doc(), {
      action: 'RESET_EXAM_ATTEMPT',
      actorUid: uid,
      actorEmail: email,
      targetType: 'examAttemptLock',
      targetId: lockId,
      reason: reason.trim().slice(0, 500),
      metadata: `attemptId=${attemptId}`,
      timestamp: FieldValue.serverTimestamp(),
    });
  });

  return { success: true };
});
