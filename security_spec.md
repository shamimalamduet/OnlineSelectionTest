# Security Specification — Freelancing Training Admission & Online Examination System

## Phase 0: Data Invariants

1. **Default-Deny Catch-All**: Any unmatched Firestore path denies all reads and writes.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Answer Key Isolation**: Correct answers live strictly in `questionKeys/{questionId}` and are readable/writable ONLY by verified admins. `questions/{questionId}` never stores answer keys.
4. **PII Isolation**: Applicant profiles (`applicants/{applicantId}`) and passport photos (`applicants/{applicantId}/private/photo`) are strictly accessible only to the owning user (`ownerUid == request.auth.uid`) or an authorized admin.
5. **Unique Mobile Registration**: Every registration atomically creates `mobileLocks/{normalizedMobile}` and `applicants/{applicantId}` via `runTransaction` enforced with `existsAfter()`.
6. **One Mobile Number, One Exam Attempt**: Every live exam attempt atomically creates `examAttemptLocks/{examId}_{normalizedMobile}` and `examAttempts/{attemptId}` enforced with `existsAfter()`. Only approved/shortlisted applicants may start live exams. Locks cannot be updated or deleted by candidates.
7. **Server Timestamps Only**: Creation timestamps (`createdAt`, `startedAt`, `savedAt`, `timestamp`) and update timestamps (`updatedAt`, `lastHeartbeatAt`, `submittedAt`) must equal `request.time`.
8. **Terminal State Locking**: Once an `examAttempt` reaches `submitted`, `auto_submitted`, or `disqualified`, candidates cannot perform further updates or mutate `answers`.
9. **Locked Answer Immutability**: Once an answer document sets `locked: true`, candidates cannot overwrite it.
10. **Monotonic Violation Counters**: Candidates may only increment violation counters (`tabSwitchCount`, `fullscreenExitCount`, `copyAttemptCount`, `refreshCount`, `totalViolations`), never decrement them.
11. **Result & Grading Integrity**: Candidates cannot set `awardedMarks`, `isCorrect`, `evaluatorComment`, or `evaluatedBy` on `answers`, and cannot create/update/delete `results`. Candidates may only read their own `results` when `isPublished == true && isTestMode == false`.
12. **Immutable Audit & Violation Logs**: `violationLogs` and `auditLogs` forbid `update`. `auditLogs` forbids `delete` even for admins.

## The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)

1. **Candidate reads answer key**: `get /questionKeys/q1` as verified non-admin candidate.
2. **Candidate self-approves application on create**: `create /applicants/AKH-2026-ABCD` with `status: "approved"`.
3. **Candidate escalates role / creates adminUsers doc**: `create /adminUsers/{uid}` as non-admin.
4. **Shadow field injection on applicant**: `create /applicants/AKH-2026-ABCD` including `"isVerified": true`.
5. **Cross-applicant PII read**: `get /applicants/AKH-2026-OTHER` where `ownerUid != request.auth.uid`.
6. **Unverified admin email spoof**: Auth token has `email: "shamimalam.doict@gmail.com"` with `email_verified: false`.
7. **Duplicate registration bypassing mobileLock**: `create /applicants/AKH-2026-DUP` without atomic `mobileLocks/{mobile}`.
8. **Duplicate exam attempt bypassing examAttemptLock**: `create /examAttempts/att2` with `isTestMode: false` when lock is absent or already exists.
9. **Candidate fakes timer timestamp**: `update /examAttempts/att1` with `currentQuestionStartedAt` set to a client future timestamp (`!= request.time`).
10. **Candidate decrements tabSwitchCount**: `update /examAttempts/att1` changing `tabSwitchCount` from `2` to `0`.
11. **Candidate mutates submitted attempt or locked answer**: `update /answers/att1_q1` when `locked == true` or attempt status is `submitted`.
12. **Candidate self-grades answer or creates result**: `create /results/att1` or `update /answers/att1_q1` setting `awardedMarks: 10`.
