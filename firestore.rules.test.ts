/**
 * Firestore Security Rules Verification Specification
 * Verifies the "Dirty Dozen" adversarial payloads documented in security_spec.md
 * against the Eight Pillars in firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  description: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    description: 'Cross-user profile read by authenticated non-owner',
    operation: 'get',
    path: '/users/user_a',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    description: 'Profile create with unverified email token',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    description: 'UID spoofing in user profile payload',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { uid: 'user_b', displayName: 'Spoofer' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    description: 'Shadow field (isAdmin) injection on profile create',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { uid: 'user_a', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    description: 'Client-forged createdAt timestamp instead of request.time',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { uid: 'user_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    description: 'Orphaned roadmap creation when parent /users/{userId} does not exist',
    operation: 'create',
    path: '/users/user_a/roadmaps/rm_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', targetRole: 'Product Manager' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    description: 'ID poisoning with illegal characters in roadmapId',
    operation: 'create',
    path: '/users/user_a/roadmaps/bad$id*chars',
    auth: { uid: 'user_a', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    description: 'Oversized resumeExcerpt exceeding 4000-char limit',
    operation: 'create',
    path: '/users/user_a/resumeReviews/rev_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', resumeExcerpt: 'x'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    description: 'Unbounded existingSkills array exceeding 25 items',
    operation: 'update',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { existingSkills: Array.from({ length: 30 }, (_, i) => `Skill ${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    description: 'Attempting to mutate immutable ownerId or createdAt on roadmap update',
    operation: 'update',
    path: '/users/user_a/roadmaps/rm_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_b' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    description: 'Terminal state bypass on cancelled or completed mentor session',
    operation: 'update',
    path: '/users/user_a/mentorSessions/ms_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { status: 'scheduled' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    description: 'Action-gate bypass updating disallowed field targetRole on roadmap',
    operation: 'update',
    path: '/users/user_a/roadmaps/rm_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { targetRole: 'Injected Role' },
    expected: 'PERMISSION_DENIED',
  },
];
