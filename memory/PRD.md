# Lernzeit — German Vocabulary Learner (PRD)

## Original Problem Statement
Full-stack web application for learning German vocabulary with Romanian translations. Focus on typing-based testing, smart spaced repetition, typo detection, and adaptive learning. Words organized in named sessions. Test queue reinforces wrong answers (re-appear after 2–5 questions). Max 20 unique words per test. Levenshtein-based scoring 0–100, article-aware. German articles colored: der=#0062a3, die=#c82936, das=#407531. JWT auth, Light + Dark mode, detailed statistics dashboard, modern minimalist educational style. Translation via DeepL API.

## Tech Stack
- Frontend: React 19 + React Router 7 + Tailwind + Shadcn UI + Recharts + sonner + axios
- Backend: FastAPI (port 8001) + Motor (MongoDB) + bcrypt + PyJWT + httpx
- DB: MongoDB
- Auth: JWT in httpOnly cookies (1-day access, 30-day refresh)
- Translation: DeepL Free API (header auth)

## User Personas
- **Romanian native speaker learning German** — needs typing practice with article color coding and spaced repetition.

## Core Requirements (Static)
- Manual word input "der Tisch" → parsed article + base
- Auto-translate DE → RO via DeepL
- Sessions group words; each session has progress bar based on mastery
- Test mode: up to 20 unique words, queue re-inserts wrong answers after 2–5 questions
- No feedback during test (only correct/incorrect flash) — full results after
- Scoring: 100 perfect / 85–95 minor typo / 70–80 wrong article / 0–50 wrong word
- SR: score<60 reset to 1d; ≥60 progression 1d → 3d → ×ease
- Stats: total words, mastered, accuracy %, streak, score history line chart, hardest words

## Implemented (2026-06-24)
- ✅ JWT custom auth (register/login/logout/me/refresh) via httpOnly cookies
- ✅ Admin seeding (admin@vocab.app / admin123)
- ✅ Sessions CRUD + per-session stats (word_count, mastered, avg_score)
- ✅ Words CRUD with auto-translation on create
- ✅ DeepL translation endpoint (DE→RO) — live verified
- ✅ Test start/submit/finish with Levenshtein scoring + spaced repetition update
- ✅ Test queue with 2–5 question reinsertion for wrong answers (client-side dynamic queue)
- ✅ Results page with per-question score + character-level diff + article color coding
- ✅ Statistics dashboard: stats grid + recharts score history line + hardest words
- ✅ Theme toggle (Light/Dark, persisted in localStorage)
- ✅ Mandatory article colors throughout UI (der/die/das)
- ✅ Responsive design (desktop + mobile)
- ✅ Backend pytest suite 23/23 passing
- ✅ E2E test pass via testing subagent

## Backlog (P1)
- Real-time typing feedback (highlight correct prefix as you type)
- Import/export word lists (CSV/JSON)
- Per-session statistics page

## Backlog (P2)
- Audio pronunciation (German TTS)
- Mobile PWA install
- Streak achievements / gamification
- Multi-user shared decks

## Known Trade-offs
- Cookies use `secure=False` (preview deploy) — flip to `True` for production HTTPS
- DeepL Free has 500k chars/month — cached translations stored per word
