# Keystra — type with intention

Keystra is a calm, refined typing studio inspired by the best of classic typing classrooms and rebuilt as a fast, original, mobile-first app. It teaches touch typing from the home row outwards, runs timed speed tests, has two short arcade games, and tracks progress privately on your device — with an optional account that syncs your practice history to a private cloud store.

It works with every keyboard you have: a laptop, a USB or Bluetooth keyboard plugged into a phone through a USB OTG adapter, or just a phone's on-screen keyboard.

- **Live (Vercel):** https://keystra-typing.vercel.app — full app with optional accounts, private cloud sync and the admin console
- **Live (GitHub Pages):** https://chavansrikar.github.io/keystra/ — static, local-only build (no accounts, zero `/api` calls)

## Highlights

- **Keyboard-first start** — on every lesson intro, timed-test intro and arcade-game intro you can press `Enter` or simply start typing to begin; no mouse needed. The first typed character is consumed as the first keystroke, the test counts down after your first key, and the existing Start buttons still work for touch users. A visible hint explains it on each intro screen.
- **Four learning paths, 49 guided lessons** — *Touch Typing* (home row onwards), *Speed & Flow* (words, phrases and pace builders), *Numbers & Symbols* (digits, punctuation, currency), and *Coding Keys* (braces, operators and terminal syntax). Every lesson has three short lines that build from drills to real words.
- **A guided lesson player** — a live prompt with per-character feedback, finger-side coaching, a colour-coded virtual keyboard that lights the next key, live WPM / accuracy / time / error HUD, pause with `Esc`, and a result screen with stars, highlights and XP.
- **Flexible practice modes** — *stop-on-mistake* mode pauses the cursor until you press the right key; switch it off in Setup to keep moving while mistakes are counted.
- **Timed speed tests** — 30 s, 1 min, 2 min and 3 min runs across *Everyday words*, *Passages* and *Numbers & symbols*. The countdown starts on your first key, auto-advances past misses, pauses with `Esc`, and awards accuracy and personal-best bonuses.
- **The arcade** — *Word Rain* (60 s, clear falling words before they land, combo up to ×3) and *Key Pop* (45 s, pop letter bubbles, golden bubbles add time). Both work with any keyboard.
- **Progress dashboard** — level and XP, WPM trend chart, weekly practice rhythm, per-path progress, trouble keys collected from real misses, streak, daily goal, quests and ten unlockable badges.
- **Phone-first, keyboard-tester included** — a live tester in Setup shows the key label, event code and whether the input came from hardware or a phone keyboard. On phones, lessons prompt you to tap the text (or the *Phone keyboard* button) only when you want the on-screen keyboard.
- **Optional accounts + private cloud sync** — create an account on the Vercel-hosted app to sync your lessons, tests, games, XP, activity and trouble keys. Each learner sees only their own history; the admin email(s) get an admin console listing all accounts with their synced history. Your theme, sound and keyboard preferences stay on the device.
- **Light and dark themes**, self-hosted fonts, local-first persistence, no trackers. The static GitHub Pages build is local-only (no `/api` calls, no accounts).

## Using a USB OTG keyboard with a phone

1. Check your phone's port — most Android phones and USB-C iPhones accept keyboards through an OTG adapter or a USB-C hub.
2. Plug the keyboard in (or pair a Bluetooth keyboard).
3. Open a lesson and press `Enter` (or just start typing, or tap **Start lesson**). Keystra listens for physical key presses directly, so the soft keyboard stays closed — just type.
4. No hardware keyboard? Tap the typing card (or **Phone keyboard**) and the hidden input opens your phone's keyboard. Every character still lands in the same lesson.

You can verify any keyboard in **Setup → Live keyboard tester**.

## Accounts and private cloud sync

- **Local-first by default.** You can use every lesson, test and game with no account. Progress lives in this browser's `localStorage` under `keystra.v1`.
- **Optional account.** Open **Account** (header avatar or `#/account`) to create an account or sign in. When you register or sign in, meaningful local progress is merged into your cloud history; signing in on another device adopts your synced history while keeping that device's theme/keyboard preferences. A local profile with no history keeps its local settings and picks up the cloud history.
- **What syncs.** Lessons, sessions, XP, activity calendar, key errors, game bests, display name and active learning path. Device preferences (theme, sound, keyboard visibility, stop-on-mistakes, daily goal) stay local.
- **Privacy.** Cloud history is stored in a private Vercel Blob store (`access: 'private'`), reachable only through this app's authenticated API. No public blob URLs exist. Each user can only read and write their own history; the admin role (configured by email) can view all accounts and their history through `#/admin`. Passwords are stored as scrypt hashes (never plaintext); sessions use an `HttpOnly`, `SameSite=Lax` cookie (plus `Secure` over HTTPS) with only a SHA-256 hash of the token stored server-side. Responses never include password hashes, and auth cookies are not accessible to page scripts.
- **Signing out** clears local learning history (including on shared devices) and deletes the server session, while keeping local preferences, onboarding and active path. **Reset** while signed in deletes both local and cloud history.
- **Static build (GitHub Pages)** has no backend: Account and Admin show a clear "open the hosted app" state and the app makes zero `/api` requests.

### API (Vercel serverless functions)

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | `{ ok, service, store, time }` — reports `fs` or `blob` |
| `POST /api/auth/register` | Create account (name, email, password ≥ 8 chars), sets session cookie |
| `POST /api/auth/login` | Sign in, sets session cookie |
| `POST /api/auth/logout` | Delete server session and clear cookie |
| `GET /api/auth/me` | `{ authenticated: false }` or `{ authenticated: true, user, progress }` |
| `GET /api/progress` | Current user's cloud progress document |
| `PUT /api/progress` | Merge and store progress (idempotent sessions, higher scores/bests win, XP credited only for new sessions) |
| `DELETE /api/progress` | Delete the signed-in user's cloud history |
| `GET /api/admin/overview` | Admin only: all users + totals |
| `GET /api/admin/history?userId=…` | Admin only: one user's account + progress |

Security details: passwords hashed with scrypt (`N=16384, r=8, p=1`) and compared in constant time; session cookies `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` (+ `Secure` on HTTPS); durable per-IP/per-account rate limits on register and login; strict request validation and JSON body size caps (8 KB auth, 512 KB progress); same-origin checks on mutations; `Cache-Control: no-store` on API responses; CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies set in `vercel.json` (mirrored by the local server); generic login error messages; admin access decided server-side from `ADMIN_EMAILS` (defaults to the project owner's email).

### Backend environment variables

| Variable | Purpose |
| --- | --- |
| `KEYSTRA_STORE` | `fs` or `blob`. Defaults to `blob` when running on Vercel with a Blob store/token; otherwise `fs`. |
| `KEYSTRA_DATA_DIR` | Data directory for the `fs` store (default `.data`, ignored by git). Used by local `npm run serve`, tests and QA. |
| `BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob store credentials. On Vercel, connecting a private Blob store injects these automatically. |
| `ADMIN_EMAILS` | Comma-separated admin emails. Defaults to `chavansrikar@gmail.com`. |

### Store layout

Private blobs / JSON files under the store root:

- `accounts/<userId>.json` — profile, email, scrypt password hash, role inputs
- `email-index/<sha256(email)>.json` — email → account id
- `sessions/<sha256(token)>.json` — session hash, user id, 30-day expiry
- `progress/<userId>.json` — cloud progress document
- `throttles/<hash>.json` — rate-limit counters

Blob writes are conditional (`ifMatch`/create-only, `allowOverwrite: false` except explicit retries) with conflict retries, so concurrent syncs from two devices merge instead of clobbering. Local filesystem writes are atomic (0600) with the same contract.

## Tech stack

- [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org) + [Vite 6](https://vite.dev)
- No UI or state library — hand-built CSS with tokens, custom properties and flat partials
- Hash-based routing (`#/lessons`, `#/lesson/tt-1`, `#/test/30/everyday`, `#/game/word-rain`… see routes below), so the same static build works at a domain root or a sub-path
- `localStorage` key `keystra.v1` holds local state; corrupt or partial data is sanitised on load
- Vercel serverless Node ESM functions under `api/` sharing `server/`; private [Vercel Blob](https://vercel.com/docs/vercel-blob) (`@vercel/blob` v3) in production, filesystem store locally
- Self-hosted [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque) and [Manrope](https://fonts.google.com/specimen/Manrope) (woff2, latin subset)

### Routes

| Hash | View |
| --- | --- |
| `#/lessons` | Lesson dashboard, paths, daily plan, insights |
| `#/lesson/:id` | Guided lesson player (e.g. `#/lesson/tt-1`) |
| `#/tests` | Test builder and recent runs |
| `#/test/:seconds/:category` | Timed test player (30/60/120/180 × `everyday\|passages\|numbers`) |
| `#/games` | Arcade overview |
| `#/game/:id` | `word-rain` or `key-pop` |
| `#/progress` | Progress dashboard |
| `#/setup` | Keyboard tester, OTG guide, preferences, profile, account status |
| `#/account` | Account create/sign-in, sync status, sign-out (hosted app; unavailable state on static) |
| `#/admin` | Admin console: all accounts + synced history (admin only) |
| anything else | Friendly 404 page |

## Getting started

Requires Node 20+ (tested on Node 26).

```bash
cd keystra
npm install
npm run dev       # http://localhost:5173 (static app; no API on this port)
```

To run the built app **with the accounts/progress API locally**, build first and use the bundled local server (filesystem store in `.data/`, same headers/CSP as production):

```bash
npm run build
npm run serve     # http://127.0.0.1:4173, API + static, fs store
# optional: PORT=4180 KEYSTRA_DATA_DIR=/tmp/keystra-data ADMIN_EMAILS=me@example.com npm run serve
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on `0.0.0.0` |
| `npm run build` | Type-check (`tsc --noEmit`) and build to `dist/` |
| `npm run preview` | Serve the production build locally with `vite preview` (static only) |
| `npm run serve` | Serve `dist/` + `/api/*` locally with the filesystem store |
| `npm test` | Unit tests (Node test runner + Vite SSR module loader) |
| `npm run qa` | Full Playwright end-to-end QA against the built app + local API |
| `npm run qa:accounts` | Backend/API contract QA against an in-process server + temp fs store |

### Tests

- `tests/unit/core.test.mjs` + `tests/unit/server.test.mjs` — 61 tests across 15 suites covering the catalog, metrics, scoring, game metadata, storage hydration, router, statistics, typing helpers, keyboard-first decision logic (`decideIntroKey`), cloud snapshot helpers, HTTP helpers, auth, progress merge, store conflicts (including Blob weak-ETag normalization and create-only conflict detection), handlers and local server. TypeScript modules are loaded through Vite's SSR loader, so there is no duplicated logic to drift.
- `tests/qa.mjs` — 249 end-to-end checks in real Chromium using real key events and timers: onboarding, strict and loose lessons, pause/resume, phone-keyboard input, keyboard tester, timed test countdown and auto-finish, both games, progress persistence, 404s, theme persistence, a 320–1440 px overflow sweep (portrait and landscape), touch onboarding, bottom-nav navigation, reset, keyboard-first start on lesson/test/game intros, accounts + cloud sync + two-device adoption + isolation + admin console + signed-in reset, and a static GitHub Pages build served from `/keystra/` that exercises the local-only flow with zero `/api` requests. Zero console/page/network error budget. Screenshots land in `/tmp/opencode/shots/keystra/` (override with `QA_SHOT_DIR`).
- `tests/accounts-qa.mjs` — 93 checks against the backend handlers with a temporary filesystem store: registration, login/logout, sessions, cookie flags, password hashing, progress merge/clamping/immutability, rate limits, admin authorization, validation, headers/CSP and on-disk invariants (no plaintext passwords or raw tokens).

```bash
npm test
npm run build
npm run qa
npm run qa:accounts
```

`npm run qa` starts its own local server with a temporary `KEYSTRA_DATA_DIR`, so it expects port `4173` to be free. If Chromium is installed elsewhere, set `PLAYWRIGHT_CHROMIUM=/path/to/chrome`.

## Scoring at a glance

- **Lessons:** 1 star for finishing, +1 for meeting the accuracy target, +1 for meeting the WPM target. Three stars also pays a +25 XP bonus on top of the lesson's base XP.
- **Tests:** base XP scales with WPM (capped at 80 WPM for the formula), +20 XP for ≥95% accuracy with at least 20 keys, +20 XP for a new personal best.
- **Games:** base XP scales with score, +20 XP for clearing the target, +15 XP for a new personal best.
- **Levels:** 300 XP per level. Streaks, daily practice goal and badges all derive from the sessions saved on this device (and synced when signed in).

## Project structure

```
keystra/
├─ index.html               # meta, pre-paint theme script, self-hosted font preloads
├─ public/                  # favicon, OG image, icons, manifest, woff2 fonts
├─ api/                     # Vercel serverless functions (thin wrappers over server/handlers.js)
│  ├─ auth/{register,login,logout,me}.js
│  ├─ progress.js
│  ├─ admin/{overview,history}.js
│  └─ health.js
├─ server/                  # shared backend modules
│  ├─ store.js              # private Blob / filesystem store + conditional writes
│  ├─ auth.js               # scrypt hashing, sessions, admin emails, cookies
│  ├─ progress.js           # sanitise + merge progress documents
│  ├─ http.js               # body parsing, same-origin checks, JSON responses
│  ├─ handlers.js           # route table + auth/progress/admin handlers
│  └─ local-server.js       # local static+API server (npm run serve, QA)
├─ src/
│  ├─ App.tsx               # hash router switch
│  ├─ state.tsx             # app state, local persistence, auth/sync, XP + sessions
│  ├─ data/catalog.ts       # courses, units, 49 lessons + generated drills
│  ├─ lib/                  # metrics, scoring, stats, storage, router, typing,
│  │                        # useTypingInput, useIntroStartKey, api, cloud, games, sound
│  ├─ components/           # Shell, Onboarding, TypingPrompt, VirtualKeyboard, StartHint…
│  ├─ views/                # Lessons, Player, Tests, TestPlayer, Games, Progress,
│  │                        # Setup, Account, Admin, NotFound + games/WordRain, KeyPop
│  └─ styles/               # tokens, shell, lessons, player, games, pages, account
├─ tests/
│  ├─ unit/core.test.mjs
│  ├─ unit/server.test.mjs
│  ├─ qa.mjs
│  └─ accounts-qa.mjs
├─ vercel.json              # security headers/CSP + immutable asset caching
└─ .github/workflows/deploy.yml
```

## Deployment

The same code feeds two hosts:

- **Vercel (canonical — accounts, sync, admin)** — project `keystra-typing` is connected to this GitHub repository, so every push to `main` ships production to https://keystra-typing.vercel.app. Vite builds `dist/`; `api/*.js` become serverless functions; `vercel.json` adds CSP/security headers and immutable caching for `/assets/*`. The production store is a **private Vercel Blob store** connected to the project (`BLOB_STORE_ID`); `ADMIN_EMAILS` is set in project environment variables. No rewrites are needed because routing is hash-based.
- **GitHub Pages (static demo/local-only)** — every push to `main` runs `.github/workflows/deploy.yml`, builds with Node 22 and publishes `dist/` through GitHub Pages. Vite's `base: './'` keeps assets working under `/keystra/`. There is no API, so the app detects the static host and works local-only with zero `/api` requests; Account/Admin pages show a link to the Vercel-hosted app.

Manual production deploy if Git deploy lags (IPv4-first needed on this host's WARP/NAT64 DNS):

```bash
PATH="$HOME/.local/npm/bin:$PATH" NODE_OPTIONS=--dns-result-order=ipv4first vercel deploy --prod --yes --project keystra-typing
```

### Privacy

By default everything you type, your settings and your progress stay in this browser's `localStorage`; nothing is sent to a server, and the static GitHub Pages build never sends data anywhere. If you choose to create an account on the Vercel-hosted app, your practice history is stored in a private Vercel Blob store, readable only through the authenticated API by you and the configured admin. Device preferences always stay local. Signing out clears local learning history; **Setup → Reset all progress** clears both local and cloud history when signed in.
