# Security Summary

**Reviewed Files**: 28
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Vulnerable Spreadsheet Dependency | `server/resumeParser.ts` | 1 | Server document parsing relied on `xlsx@0.18.5`, which had known prototype pollution and regular-expression denial-of-service vulnerabilities when scanning uploaded spreadsheets. | High | Fixed | Removed `xlsx` from dependencies and replaced it with hardened `JSZip` OpenXML parsing (`xl/sharedStrings.xml`, `xl/worksheets/sheet*.xml`), OpenDocument (`ods`) XML parsing, and strict CSV/TSV extraction with zip-entry/byte caps. |
| Cross-Origin Request Policy | `server.ts` | 279 | API routes had no origin enforcement, rate limiting, or HTTP hardening headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), and raw upstream error strings could leak details. | Medium | Fixed | Added `isAllowedOrigin` checks rejecting untrusted browser origins (`403`), sliding-window per-IP rate limiting on `/api/coach` and `/api/workspace`, security headers, and sanitized `parseUpstreamError` responses. |
| Malformed Archive & Upload Guards | `server/resumeParser.ts` | 48 | Corrupted or oversized ZIP-based documents (`.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`) and non-PDF files could trigger unbounded inflation or vague parser errors. | Medium | Fixed | Enforced `MAX_ZIP_ENTRIES` (`400`), `MAX_ZIP_TEXT_PART_BYTES` (`8 MB`), base64 character validation, `%PDF-` header checks, and `0`-byte / `>12 MB` upload rejection returning clean `400` responses. |
| Auth Token Edge Cases | `src/middleware/auth.ts` | 22 | Empty/short Bearer tokens passed straight to token verification and expired tokens did not trigger an automatic silent refresh on the client. | Medium | Fixed | Added minimum token format validation in `requireAuth`, sanitized `auth/id-token-expired` and `auth/id-token-revoked` `401` handling, and updated `authFetch` to retry once with `getIdToken(true)` on `401`. |
| Unauthenticated Data Access Surface | `src/db/careerRepository.ts` | 248 | Roadmap module drill drafts and coach feedback had no schema sanitization or persistence boundary on PostgreSQL writes. | Low | Fixed | Added `sanitizeRoadmapModules` enforcing length bounds (`2500` chars per drill draft, clamped feedback arrays) and strict `userId` ownership filtering on every Cloud SQL query. |
| Dead Firestore Client Probe | `src/lib/firebase.ts` | 78 | Unused Firestore client code probed `/test/connection` on page load even after migration to Cloud SQL PostgreSQL. | Low | Fixed | Removed unused Firestore client imports, deleted dead `firestoreService.ts`, and isolated Firebase client SDK strictly to Authentication. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` | Gemini API key (`process.env.GEMINI_API_KEY`) and Cloud SQL credentials (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) remain strictly server-side and are never returned to the browser. |
| SQL Database Isolation | `src/db/careerRepository.ts` | All queries use Drizzle ORM parameterized statements and explicitly filter mutations/reads by the authenticated `users.uid` (`userId`) owner ID. |
| Access Control | `src/middleware/auth.ts` | Every `/api/workspace*` endpoint requires a verified Firebase ID token via `requireAuth`, returning `401` when missing or expired. |

## PoC Verification

### Unauthenticated Access to Protected Workspace Routes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing or Invalid Sign-In Token Handling |
| Impact | High |
| Affected File | `src/middleware/auth.ts:22` |
| Test Scenario | Sending `GET /api/workspace` without an `Authorization: Bearer <token>` header or with `Bearer invalid` |

#### How It Was Fixed
`requireAuth` checks that the `Authorization` header starts with `Bearer `, verifies minimum token length, validates the JWT via `firebaseAdminAuth.verifyIdToken()`, and maps expired/invalid tokens to HTTP `401` without leaking stack traces.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `/api/workspace` (`server.ts`) and invokes `requireAuth` (`src/middleware/auth.ts:22`) | Enters auth middleware |
| 2 | `authHeader` is missing or invalid (`!token || token.length < 20`), or `verifyIdToken` rejects | Auth check fails cleanly |
| 3 | Responds with HTTP `401` and safe JSON message | **Handled Safely** |

#### Conclusion
**Fix Verified** - No unauthenticated or forged-token request can reach PostgreSQL workspace handlers.

### Malicious or Malformed Spreadsheet / Archive Upload

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Archive / Spreadsheet Parsing |
| Impact | High |
| Affected File | `server/resumeParser.ts:48` |
| Test Scenario | Uploading a crafted `.xlsx` archive with excessive ZIP entries (`> 400`) or invalid base64 / fake `%PDF-` bytes |

#### How It Was Fixed
Replaced `xlsx` with `safeLoadZip` (`server/resumeParser.ts`) which enforces entry-count and extracted-part byte limits before reading XML text, alongside `%PDF-` signature validation for PDFs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `POST /api/coach/resume-extract` (`server.ts`) and calls `parseResumeDocument` | Enters document parser |
| 2 | `safeLoadZip` checks archive structure and entry count (`> 400`) or PDF header check (`%PDF-`) | Rejects invalid/oversized payload |
| 3 | Route catches validation error and returns HTTP `400` without parsing untrusted cells | **Handled Safely** |

#### Conclusion
**Fix Verified** - Legacy `xlsx` vulnerabilities are eliminated and malformed uploads are safely rejected with `400`.
