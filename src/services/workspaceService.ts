import { User } from 'firebase/auth';
import { authFetch, optionalAuthFetch } from '../lib/firebase';
import {
  ForgedResumeData,
  QuotaStatus,
  ResumeReview,
  RoadmapModule,
  TransitionRoadmap,
  UserProfile,
} from '../types/career';

async function parseJsonResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || fallbackMessage);
  }
  return data as T;
}

export async function fetchQuotaStatus(): Promise<QuotaStatus> {
  const res = await optionalAuthFetch('/api/quota', { method: 'GET' });
  const data = await parseJsonResponse<{ quota: QuotaStatus }>(
    res,
    'Unable to check AI usage credits.'
  );
  return data.quota;
}

export async function fetchWorkspaceBundle(_user: User): Promise<{
  profile: UserProfile;
  roadmaps: TransitionRoadmap[];
  resumeReviews: ResumeReview[];
  quota?: QuotaStatus;
}> {
  const res = await authFetch('/api/workspace', { method: 'GET' });
  return parseJsonResponse(res, 'Unable to load saved workspace records.');
}

export async function deleteAccountSql(): Promise<void> {
  const res = await authFetch('/api/workspace/account', {
    method: 'DELETE',
  });
  await parseJsonResponse<{ ok: boolean }>(
    res,
    'Unable to delete your saved account records.'
  );
}

export async function saveUserProfileSql(profile: UserProfile): Promise<UserProfile> {
  const res = await authFetch('/api/workspace/profile', {
    method: 'PUT',
    body: JSON.stringify(profile),
  });
  const data = await parseJsonResponse<{ profile: UserProfile }>(res, 'Unable to save profile.');
  return data.profile;
}

export async function createRoadmapSql(
  roadmap: Omit<TransitionRoadmap, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<TransitionRoadmap> {
  const res = await authFetch('/api/workspace/roadmaps', {
    method: 'POST',
    body: JSON.stringify(roadmap),
  });
  const data = await parseJsonResponse<{ roadmap: TransitionRoadmap }>(
    res,
    'Unable to save roadmap.'
  );
  return data.roadmap;
}

export async function updateRoadmapProgressSql(
  roadmapId: string,
  modules: RoadmapModule[],
  status: 'active' | 'archived' | 'completed'
): Promise<void> {
  const res = await authFetch(`/api/workspace/roadmaps/${encodeURIComponent(roadmapId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ modules, status }),
  });
  await parseJsonResponse(res, 'Unable to update roadmap progress.');
}

export async function deleteRoadmapSql(roadmapId: string): Promise<void> {
  const res = await authFetch(`/api/workspace/roadmaps/${encodeURIComponent(roadmapId)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res, 'Unable to delete roadmap.');
}

export async function createResumeReviewSql(
  review: Omit<ResumeReview, 'id' | 'ownerId' | 'createdAt'>
): Promise<ResumeReview> {
  const res = await authFetch('/api/workspace/resume-reviews', {
    method: 'POST',
    body: JSON.stringify(review),
  });
  const data = await parseJsonResponse<{ review: ResumeReview }>(
    res,
    'Unable to save resume evaluation.'
  );
  return data.review;
}

export async function updateResumeReviewSql(
  reviewId: string,
  updates: {
    improvedResumeText?: string;
    projectedScore?: number;
    positioningHeadline?: string;
    forgedData?: ForgedResumeData;
  }
): Promise<void> {
  const res = await authFetch(`/api/workspace/resume-reviews/${encodeURIComponent(reviewId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  await parseJsonResponse(res, 'Unable to update saved resume.');
}

export async function deleteResumeReviewSql(reviewId: string): Promise<void> {
  const res = await authFetch(`/api/workspace/resume-reviews/${encodeURIComponent(reviewId)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res, 'Unable to delete resume evaluation.');
}
