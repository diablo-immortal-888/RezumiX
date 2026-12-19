# REZUMIX — Personalized Career Transition Studio

Rezumix is a full-stack career transition studio designed for students, graduates, and mid-career switchers. It combines skill gap mapping, interactive transition roadmaps with compensation benchmarking, multi-format resume analysis & forging, and real-time AI voice & chat coaching.

## Core Modules

1. **Skill Profiler & Path Recommender**: Inventory existing skills, education, and weekly bandwidth to generate tailored transition paths, readiness triage scores, and market search insights.
2. **Personalized Transition Roadmap**: Track phased modules, practice drills with AI critique, regional salary & negotiation playbooks, and export formatted Print/PDF, HTML, or Markdown reports.
3. **Resume Upgrade Lab**: Upload PDF, Word (`.doc`/`.docx`), Excel (`.xls`/`.xlsx`/`.csv`), PowerPoint (`.ppt`/`.pptx`), RTF, TXT, OpenDocument, or image files for readiness scoring, keyword gap analysis, JD tailoring, and 1-page ATS-safe PDF forging.

## Environment & Database Setup

Configure environment variables following `.env.example`:

- `GEMINI_API_KEY` — Gemini API key injected on the server.
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` (and optional `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) — Cloud SQL PostgreSQL connection parameters.
- `DAILY_AI_QUOTA_SIGNED_IN`, `DAILY_AI_QUOTA_GUEST` — optional daily UTC AI usage limits.

Push the Drizzle schema to a fresh PostgreSQL instance:

```bash
npm run db:push
```

## Development & Verification

```bash
npm run lint    # TypeScript type-check
npm run build   # Vite production bundle
npm run dev     # Start Express + Vite dev server on port 3000
```

Health check endpoint: `GET /api/health`
