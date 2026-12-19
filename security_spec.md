# Security Specification & Payload-First TDD (`Career Pivot Coach`)

## 1. Data Invariants
1. **Owner-Bound Privacy (PII Isolation)**: Every user document (`/users/{userId}`) and all nested subcollections (`roadmaps`, `resumeReviews`, `mentorSessions`) belong strictly to `userId == request.auth.uid` with `request.auth.token.email_verified == true`. No cross-user reads or writes are permitted.
2. **Relational Master Gate**: A subcollection document (`roadmaps`, `resumeReviews`, `mentorSessions`) can only be created if the parent `/users/{userId}` document exists.
3. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Terminal State Locking**: Once a `TransitionRoadmap` reaches `status == 'completed'`, or a `MentorSession` reaches `status == 'completed'` or `'cancelled'`, all further updates are denied.
5. **Bounded Payloads**: Every string field has strict `.size()` bounds, every array has strict `.size()` bounds, and document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Profile Read**: Authenticated User B attempts `get(/users/userA)`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts `set(/users/userA, ...)`. Expected: `PERMISSION_DENIED`.
3. **UID Spoofing on Profile Create**: User A creates `/users/userA` with `uid: "userB"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Field Injection on Profile**: User A creates `/users/userA` with extra key `isAdmin: true`. Expected: `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: User A creates `/users/userA` with `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()`. Expected: `PERMISSION_DENIED`.
6. **Orphan Roadmap Write**: User A creates `/users/userA/roadmaps/rm1` before `/users/userA` exists. Expected: `PERMISSION_DENIED`.
7. **ID Poisoning**: User A writes `/users/userA/roadmaps/invalid$id!with*badchars`. Expected: `PERMISSION_DENIED`.
8. **Denial-of-Wallet Oversized String**: User A writes `resumeReviews` with `resumeExcerpt` of 10,000 chars (`> 4000`). Expected: `PERMISSION_DENIED`.
9. **Unbounded Array Attack**: User A writes `existingSkills` with 40 items (`> 25`). Expected: `PERMISSION_DENIED`.
10. **Immutable Field Mutation**: User A updates `/users/userA/roadmaps/rm1` attempting to mutate `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
11. **Terminal State Bypass**: User A updates a `mentorSessions` doc whose `status` is `'cancelled'` back to `'scheduled'`. Expected: `PERMISSION_DENIED`.
12. **Disallowed Field Update (Action Bypass)**: User A updates `roadmaps/rm1` attempting to modify `targetRole` (`affectedKeys` allows only `modules`/`status`/`updatedAt`). Expected: `PERMISSION_DENIED`.
