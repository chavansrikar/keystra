# Keystra — type with intention

Keystra is a calm, refined typing studio inspired by the best of classic typing classrooms and rebuilt as a fast, original, mobile-first app. It teaches touch typing from the home row outwards, runs timed speed tests, has two short arcade games, and tracks progress privately on your device.

It works with every keyboard you have: a laptop, a USB or Bluetooth keyboard plugged into a phone through a USB OTG adapter, or just a phone's on-screen keyboard.

- **Live (Vercel):** https://keystra-typing.vercel.app
- **Live (GitHub Pages):** https://chavansrikar.github.io/keystra/

## Highlights

- **Four learning paths, 49 guided lessons** — *Touch Typing* (home row onwards), *Speed & Flow* (words, phrases and pace builders), *Numbers & Symbols* (digits, punctuation, currency), and *Coding Keys* (braces, operators and terminal syntax). Every lesson has three short lines that build from drills to real words.
- **A guided lesson player** — a live prompt with per-character feedback, finger-side coaching, a colour-coded virtual keyboard that lights the next key, live WPM / accuracy / time / error HUD, pause with `Esc`, and a result screen with stars, highlights and XP.
- **Flexible practice modes** — *stop-on-mistake* mode pauses the cursor until you press the right key; switch it off in Setup to keep moving while mistakes are counted.
- **Timed speed tests** — 30 s, 1 min, 2 min and 3 min runs across *Everyday words*, *Passages* and *Numbers & symbols*. The countdown starts on your first key, auto-advances past misses, pauses with `Esc`, and awards accuracy and personal-best bonuses.
- **The arcade** — *Word Rain* (60 s, clear falling words before they land, combo up to ×3) and *Key Pop* (45 s, pop letter bubbles, golden bubbles add time). Both work with any keyboard.
- **Progress dashboard** — level and XP, WPM trend chart, weekly practice rhythm, per-path progress, trouble keys collected from real misses, streak, daily goal, quests and ten unlockable badges.
- **Phone-first, keyboard-tester included** — a live tester in Setup shows the key label, event code and whether the input came from hardware or a phone keyboard. On phones, lessons prompt you to tap the text (or the *Phone keyboard* button) only when you want the on-screen keyboard.
- **Light and dark themes**, self-hosted fonts, local-only persistence, no accounts, no trackers, no backend.

## Using a USB OTG keyboard with a phone

1. Check your phone's port — most Android phones and USB-C iPhones accept keyboards through an OTG adapter or a USB-C hub.
2. Plug the keyboard in (or pair a Bluetooth keyboard).
3. Open a lesson and press **Start lesson**. Keystra listens for physical key presses directly, so the soft keyboard stays closed — just type.
4. No hardware keyboard? Tap the typing card (or **Phone keyboard**) and the hidden input opens your phone's keyboard. Every character still lands in the same lesson.

You can verify any keyboard in **Setup → Live keyboard tester**.

## Tech stack

- [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org) + [Vite 6](https://vite.dev)
- No UI or state library — hand-built CSS with tokens, custom properties and flat partials
- Hash-based routing (`#/lessons`, `#/lesson/tt-1`, `#/test/30/everyday`, `#/game/word-rain`… see routes below), so the same static build works at a domain root or a sub-path
- `localStorage` key `keystra.v1` holds everything; corrupt or partial data is sanitised on load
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
| `#/setup` | Keyboard tester, OTG guide, preferences, profile |
| anything else | Friendly 404 page |

## Getting started

Requires Node 20+ (tested on Node 26).

```bash
cd keystra
npm install
npm run dev       # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on `0.0.0.0` |
| `npm run build` | Type-check (`tsc --noEmit`) and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests (Node test runner + Vite SSR module loader) |
| `npm run qa` | Full Playwright end-to-end QA against the built app |

### Tests

- `tests/unit/core.test.mjs` — 32 tests across 8 suites covering the catalog, metrics, scoring, game metadata, storage hydration, router, statistics and typing helpers. It loads the real TypeScript modules through Vite's SSR loader, so there is no duplicated logic to drift.
- `tests/qa.mjs` — 185 end-to-end checks in real Chromium using real key events and timers: onboarding, strict and loose lessons, pause/resume, phone-keyboard input, keyboard tester, timed test countdown and auto-finish, both games, progress persistence, 404s, theme persistence, a 320–1440 px overflow sweep (portrait and landscape), touch onboarding, bottom-nav navigation, reset and a zero-error budget. Screenshots land in `/tmp/opencode/shots/keystra/` (override with `QA_SHOT_DIR`).

```bash
npm test
npm run build
npm run qa
```

If Chromium is installed elsewhere, set `PLAYWRIGHT_CHROMIUM=/path/to/chrome` before running `npm run qa`. The QA script expects port `4173` to be free.

## Scoring at a glance

- **Lessons:** 1 star for finishing, +1 for meeting the accuracy target, +1 for meeting the WPM target. Three stars also pays a +25 XP bonus on top of the lesson's base XP.
- **Tests:** base XP scales with WPM (capped at 80 WPM for the formula), +20 XP for ≥95% accuracy with at least 20 keys, +20 XP for a new personal best.
- **Games:** base XP scales with score, +20 XP for clearing the target, +15 XP for a new personal best.
- **Levels:** 300 XP per level. Streaks, daily practice goal and badges all derive from the sessions saved on this device.

## Project structure

```
keystra/
├─ index.html               # meta, pre-paint theme script, self-hosted font preloads
├─ public/                  # favicon, OG image, icons, manifest, woff2 fonts
├─ src/
│  ├─ App.tsx               # hash router switch
│  ├─ state.tsx             # app state, persistence, XP + session recording
│  ├─ data/catalog.ts       # courses, units, 49 lessons + generated drills
│  ├─ lib/                  # metrics, scoring, stats, storage, router, typing,
│  │                        # useTypingInput, games, sound
│  ├─ components/           # Shell, Onboarding, TypingPrompt, VirtualKeyboard…
│  ├─ views/                # Lessons, Player, Tests, TestPlayer, Games, Progress,
│  │                        # Setup, NotFound + games/WordRain and games/KeyPop
│  └─ styles/               # tokens, shell, lessons, player, games, pages
├─ tests/
│  ├─ unit/core.test.mjs
│  └─ qa.mjs
└─ .github/workflows/deploy.yml
```

## Deployment

The app is a static bundle (`dist/`) and is deployed to two hosts from the same code:

- **GitHub Pages** — every push to `main` runs `.github/workflows/deploy.yml`, builds with Node 22 and publishes `dist/` through GitHub Pages. Vite's `base: './'` keeps assets working under `/keystra/`.
- **Vercel** — the `keystra-typing` project uses framework preset **Vite** (`npm run build` → `dist`) and is connected to this GitHub repository, so every push to `main` also ships production to https://keystra-typing.vercel.app. Because routing is hash-based, no rewrites are needed.

### Privacy

Everything you type, your settings and your progress stay in this browser's `localStorage`. Nothing is sent to a server. Clearing site data or using **Setup → Reset all progress** returns Keystra to a fresh install.
