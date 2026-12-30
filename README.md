# PlacementPrep 2029

**Personal Learning and Placement Preparation Tracker**

PlacementPrep 2029 is a private, cloud-synchronized learning workspace for B.Tech AIML students preparing for software engineering and AI-related placements. It combines a daily planner, 12-week roadmap, learning library, YouTube resources, rich-text notes, test tracking, spaced repetition, analytics, and account settings.

## Project Overview

The application helps students:

- Plan realistic daily placement-preparation work.
- Follow a structured 12-week roadmap.
- Track subjects, topics, study time, tests, revisions, and completion.
- Store private study notes and screenshots.
- Review real progress through Supabase-backed analytics.
- Export their own data and manage account preferences.

It is designed for personal use and keeps each user's preparation records isolated through Supabase authentication and PostgreSQL Row Level Security.

## Main Features

### Dashboard

- User-specific task and study summaries.
- Weekly completion calculations from actual task records.
- Upcoming revisions and test counts.
- Quick links to preparation modules.

### Daily Planner

- Create, edit, reschedule, and delete tasks.
- Track planned and actual duration.
- Update task status and priority.
- Preserve original scheduled dates in the task history model.
- Use subject and activity-block organization.

### 12-Week Roadmap

- New users select their own preparation start date; the default is January 1, 2027.
- Use Asia/Kolkata for official preparation dates and progress.
- Generate 12 weeks and 84 days from the selected date, keeping Day 1 on that exact date.
- Show sequential Day 1–Day 7 labels with the calendar weekday and date.
- Reuse the existing curriculum and select the preferred weekly revision weekday.
- Initialize the roadmap atomically and only once per user; existing weeks are never replaced.
- Align an existing December 28, 2026 roadmap with an authenticated, non-destructive operation that preserves progress and reschedule history.
- Expand weeks and days.
- Edit roadmap topics and add custom future weeks.
- Delete only custom weeks and their roadmap-linked records.
- Connect roadmap tasks to the Daily Planner.

### My Learning

- Create and normalize subjects.
- Prevent duplicate subjects for an authenticated user.
- Create, edit, search, filter, and delete topics.
- Track topic status, descriptions, learning goals, dates, difficulty, and study time.
- Show subject-wise progress.

### YouTube Library

- Save valid YouTube URLs.
- Extract video IDs and display thumbnails.
- Categorize videos by subject and topic.
- Track watch status and personal notes.
- Edit and delete saved videos.

### Notes Manager

- Create and edit rich-text notes with TipTap.
- Use headings, formatting, alignment, lists, blockquotes, code, and undo/redo.
- Paste text and screenshots.
- Upload, preview, remove, and drag-and-drop PNG, JPEG, and WEBP images.
- Store images in private Supabase Storage.
- Link notes to subjects and topics.
- Search, filter, sort, and pin notes.

### Marks and Tests

- Create, edit, and delete test records.
- Link tests to subjects and topics.
- Automatically use the database-calculated test percentage.
- View total tests, average score, and best score.
- Search and filter test history.

### Revision Tracker

- Schedule revisions for existing learning topics.
- Record revision number, scheduled date, duration, status, completion date, and notes.
- Explicitly mark revisions complete.
- Filter today, upcoming, overdue, completed, and all revisions.
- Reschedule or delete revisions.

### AI Assessment

- Generate daily and weekly assessments only from topics stored as completed for the matching date range.
- Exclude assessments before January 1, 2027 from official assessment, score, and weak-topic statistics while preserving their history.
- Build custom assessments from the signed-in user's completed topics.
- Validate AI-generated question count, answer structure, difficulty, and source topic ownership before saving.
- Navigate questions, optionally use a timer, submit once, and review scores and explanations.
- Use a rubric and manual self-assessment for coding questions; no code is executed.
- Review history, topic accuracy, and assessment trends in Analytics.
- Delete one owned assessment or clear the signed-in user's assessment history; linked questions and answers are removed through the existing cascading foreign keys.
- Gemini question generation requires the optional server-only `GEMINI_API_KEY`; without it, generation reports that configuration is missing and does not fall back to fabricated questions. The default model is `gemini-3.8-flash`; override it with server-only `GEMINI_MODEL` if needed. A primary timeout goes directly to one fallback attempt; HTTP 503 responses get at most two exponential-backoff retries before one fallback attempt. Generation uses a bounded 42-second provider budget. Other provider errors do not trigger fallback.

### Analytics

- Recharts visualizations for study activity, study time by subject, task completion, topic status, test performance, and revisions.
- Official analytics use January 1, 2027 as the earliest preparation date; setup-time task completions, study sessions, marks, and assessments are excluded from official progress.
- 7-day, 30-day, 90-day, all-time, custom-date, and subject filters.
- Actual study sessions and task actual durations only.
- AI assessment trends, subject performance, and weak topics from submitted answer records.
- No fabricated or planned-only statistics.

### Settings

- Edit the profile name.
- View the authenticated account email.
- Configure daily study goals, start time, timezone, learning days, revision day, and subject goals.
- Change the password through Supabase Auth.
- Log out.
- Export notes, tasks, tests, topics, and complete account data from the browser.
- Explain account deletion safely without destructive automation.

## Technology Stack

| Technology | Purpose | Verified Version |
|---|---|---|
| Next.js | React App Router application framework | 15.5.31 |
| React | Component-based UI | 19.3.1 |
| TypeScript | Type-safe application code | 5.9.3 |
| Tailwind CSS | Utility-first responsive styling | 4.3.5 |
| Supabase Auth | User authentication and password operations | 2.121.0 |
| Supabase PostgreSQL | Persistent application database | Supabase project |
| Supabase SSR | Server and browser session clients | 0.12.7 |
| Supabase Storage | Private note image storage | Supabase project |
| Row Level Security | User-owned database and Storage access | PostgreSQL policies |
| Recharts | Analytics charts and trends | 3.11.3 |
| TipTap | Rich-text note editor | 3.35.3 |
| Lucide React | Interface icons | 1.96.0 |
| UUID | Browser-compatible secure UUID generation | 14.0.3 |
| Zod | Application validation dependency | 4.6.7 |
| ESLint | Source linting | 9.39.5 |

## Application Architecture

```mermaid
flowchart LR
  Browser[Browser / Responsive UI] --> Next[Next.js App Router]
  Next --> Auth[Supabase Auth]
  Next --> DB[(Supabase PostgreSQL)]
  Next --> Storage[(Private Supabase Storage)]
  Browser --> SignedURLs[Short-lived signed image URLs]
  DB --> RLS[Row Level Security]
  Storage --> StorageRLS[Authenticated owner-folder policies]
```

Server Components verify the authenticated session and load user-scoped records. Client Components perform authenticated CRUD operations and browser-side exports. Database operations use the authenticated Supabase client with both ownership filters and RLS policies.

## Database Design

The initial migration creates:

| Table | Purpose |
|---|---|
| `profiles` | User profile information and account metadata |
| `user_settings` | Daily target, schedule, timezone, revision settings, and subject goals |
| `subjects` | User subject catalog |
| `roadmap_weeks` | 12-week and custom roadmap weeks |
| `roadmap_days` | Days belonging to roadmap weeks |
| `topics` | Learning topics, status, dates, goals, and actual study time |
| `tasks` | Daily and roadmap tasks, planned and actual durations |
| `task_reschedule_history` | Previous and replacement scheduled dates |
| `study_sessions` | Recorded study duration and session dates |
| `learning_resources` | User learning-resource records |
| `youtube_videos` | Saved YouTube videos, watched state, and notes |
| `notes` | Rich-text JSON, tags, links, and pin state |
| `test_results` | Test records with a database-generated percentage |
| `revisions` | Topic revision schedules and completion history |

Migration 005 creates a private `note-images` Storage bucket. Images are stored below `<auth.uid()>/<note-id>/` and Storage policies allow authenticated users to read, upload, update, and delete only their own folder objects.

Migration 006 adds `preferred_timezone` and `subject_goals` to `user_settings`.

Migration 007 adds `ai_assessments`, `ai_assessment_questions`, and `ai_assessment_answers`, with authenticated owner-only RLS and score-submission/review functions. Apply it once in the Supabase SQL Editor before using the feature; do not rerun earlier migrations. Correct answers are not selectable through the normal question-table API and are returned by the review function only after a completed, owner-verified assessment.

Migration 008 updates the `roadmap_start_date` default and installs the owner-scoped `align_initial_roadmap_dates()` function. Existing users with the original December 28 roadmap must apply this migration once, then use **Align dates** on the Roadmap page. It updates only the authenticated user's original weeks 1–12, their 84 roadmap days, unchanged-date planner tasks linked to those days, and that user's old default start-date setting. It does not delete records, change completion state, update manually rescheduled tasks, alter topics or subjects, or modify `task_reschedule_history` or RLS policies.

## Project Folder Structure

```text
PlacementPrep-2029/
├── src/
│   ├── app/
│   │   ├── (app)/       Dashboard, Planner, Roadmap, Learning, Videos,
│   │   │                 Notes, Marks, Revisions, AI Assessment, Analytics, Settings
│   │   ├── (auth)/      Login, signup, password reset
│   │   └── auth/        Supabase OAuth callback route
│   ├── components/
│   │   ├── ai-assessment/
│   │   ├── analytics/
│   │   ├── layout/
│   │   ├── learning/
│   │   ├── marks/
│   │   ├── notes/
│   │   ├── planner/
│   │   ├── revisions/
│   │   ├── roadmap/
│   │   ├── settings/
│   │   ├── ui/
│   │   └── videos/
│   ├── lib/
│   │   ├── ai-assessment/
│   │   ├── constants/
│   │   ├── roadmap/
│   │   ├── supabase/
│   │   └── utils/
│   └── types/
├── supabase/
│   └── migrations/
├── .env.example
├── package.json
└── README.md
```

## Installation and Setup

### Prerequisites

- Node.js 20 or newer
- npm
- A Supabase project

### Local setup

```bash
git clone <your-repository-url>
cd PlacementPrep-2029
npm install
```

Copy the environment example:

```bash
cp .env.example .env.local
```

Set placeholders in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
NEXT_PUBLIC_SITE_URL=http://localhost:3000
GEMINI_API_KEY=your-server-only-gemini-api-key
GEMINI_MODEL=gemini-3.8-flash
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
```

Run migrations in Supabase SQL Editor in numerical order:

```text
001_initial_schema.sql
002_grant_authenticated_privileges.sql
003_roadmap_initialization.sql
004_delete_custom_roadmap_week.sql
005_notes_private_storage.sql
006_stage6_settings.sql
007_ai_assessments.sql
008_align_initial_roadmap_dates.sql
009_personal_roadmap_generation.sql
```

For an existing project that has already applied migrations 001–007, apply migration 008 once to enable the optional legacy-roadmap alignment action. Do not rerun prior migrations.

Apply migration 009 once after migration 003 to enable atomic, per-user roadmap generation and preference saving. It adds an authenticated, invoker-rights RPC that validates the 12-week/84-day date sequence, calls the existing idempotent initializer, and saves the selected start date, daily goal, and revision weekday only when initialization succeeds. It does not replace existing roadmaps or change RLS policies.

Start the application:

```bash
npm run dev
```

Open `http://localhost:3000`.

### Validation commands

```bash
npm run typecheck
npm run lint
npm run build
npm run start
```

## Environment Variables

| Variable | Required | Purpose |
|---|---:|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Public browser-safe Supabase anon/publishable key |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Application URL used in auth-related configuration |
| `GEMINI_API_KEY` | Optional | Server-only AI question-generation credential |
| `GEMINI_MODEL` | Optional | Gemini `generateContent` model; defaults to `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODEL` | Optional | One-time fallback after a primary timeout or exhausted HTTP 503 retries; defaults to `gemini-3.5-flash-lite` |

Never put the Supabase service-role key in a `NEXT_PUBLIC_*` variable or frontend source.
To enable AI question generation, set `GEMINI_API_KEY` in local `.env.local` or deployment secret settings and restart/redeploy. Never add a `NEXT_PUBLIC_` prefix. The primary and fallback model names can optionally be set with `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL`.

## Screenshots

Screenshots are not included in the current repository. Add real application screenshots here after manual browser testing, for example:

- Dashboard
- Daily Planner
- 12-Week Roadmap
- My Learning
- YouTube Library
- Notes Editor
- Marks and Tests
- Revision Tracker
- Analytics
- Settings

Do not use invented demo screenshots or fake application data.

## Security

- Supabase Auth authenticates each browser session.
- Personal tables use `auth.uid() = user_id` RLS policies.
- Profile RLS uses `auth.uid() = id`.
- Settings reads and writes are user-scoped.
- Note images use private Storage and owner-folder policies.
- Image paths are validated before database or Storage operations.
- Browser code uses the public anon key, never a service-role key.
- Account deletion is intentionally not automated.
- `.env.local` and build/output directories are excluded by `.gitignore`.

## What I Learned

This project demonstrates:

- Next.js App Router server/client architecture.
- React and TypeScript application design.
- Responsive Tailwind CSS interfaces.
- Supabase authentication and SSR sessions.
- PostgreSQL schema design and foreign keys.
- Row Level Security and ownership-scoped CRUD.
- Private file storage with signed URLs.
- TipTap rich-text editing and image handling.
- Recharts analytics.
- Browser-generated JSON and CSV backups.
- Date, timezone, and progress calculations.
- Error handling, loading states, and optimistic UI safeguards.

## Future Improvements

- Live browser and cross-user authenticated testing.
- Marks and revision chart enhancements.
- Full account data import from backups.
- Optional theme selection.
- Automated account-deletion workflows using a secure owner-confirmation process.
- Automated end-to-end Playwright tests.
- Automated database migration status tooling.

These improvements are not currently implemented and are not represented as existing features.

## AI Assessment Free API Configuration

AI Assessment uses a server-side provider fallback chain (never exposed via `NEXT_PUBLIC_*`):

1. **Google Gemini API** (`GEMINI_API_KEY`) — primary provider; tries `GEMINI_MODEL`, then `GEMINI_FALLBACK_MODEL`.
2. **Groq API** (`GROQ_API_KEY`) — fallback provider using OpenAI-compatible chat completions.

### Setup Steps

1. **Google Gemini (Google AI Studio)**:
   - Sign in at Google AI Studio and create an API key.
   - Set `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.8-flash`), and `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`).
2. **Groq (Free-tier fallback)**:
   - Create an API key in the Groq Console.
   - Set `GROQ_API_KEY` and `GROQ_MODEL` (default `openai/gpt-oss-120b`). Note: older models such as `llama-3.3-70b-versatile` have been retired from Groq's free tier.
3. **Local development**: Add the variables to `.env.local` (never commit `.env.local`), then **restart** `npm run dev`.
4. **Vercel deployment**: Add the same variables in **Project Settings → Environment Variables**, then redeploy.

> Free tiers have rate limits (RPM/RPD), quota caps, and occasional temporary unavailability (HTTP `429` / `503`). If Groq is not configured, it is skipped automatically; if all configured providers fail, no simulated questions or incomplete assessment records are saved.

## Author

PlacementPrep 2029 project owner.

No verified GitHub or LinkedIn profile was available in the project files, so no contact links are added.
