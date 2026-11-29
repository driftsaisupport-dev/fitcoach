# FitCoach AI: security audit

**Bottom line:** another user of this web app cannot reach your phone's storage, and you cannot reach theirs. There is no server, no database and no account. Each phone's data lives only inside that phone's browser.

## Why nobody can read other phones' data
- **localStorage is per device and per website.** A browser never sends localStorage anywhere by itself. This app has no backend and never uploads data, so there is nothing central to hack.
- **The camera is processed on the phone.** Video frames go straight from the camera into the on-device AI. No frame is ever sent over the network.
- **The only network requests** are downloads of the AI engine (bundled in `lib/`) and the pose model file. Nothing about the user is sent.

## Attacks tested, and fixes made

| # | Attack / bug | Result before | Fix |
|---|---|---|---|
| 1 | **Malicious backup file** (`.json` with `<img onerror>` / script payloads in name, photo, reps, ids) | ❌ Attacker code **ran** (XSS) | Every imported or loaded field is validated against a strict schema: numbers are range-checked, options are whitelisted, images must be real `data:image/jpeg/png/webp` base64, text is length-limited, and ids match `[a-z0-9]`. All output is HTML-escaped. |
| 2 | Injected HTML that bypasses #1 | n/a | **Content Security Policy** added. Inline scripts and event handlers are blocked by the browser (verified). Scripts can come only from this site, plus a pinned CDN as backup. No `eval`. |
| 3 | Prototype pollution (`__proto__` in backup) | safe | Only known exercise ids are copied. |
| 4 | Corrupted / tampered localStorage | ❌ Blank white screen | Safe parsing and auto-repair. A damaged profile is skipped instead of crashing the app. |
| 5 | Storage blocked (private mode / Safari settings) | ❌ Crash on start | In-memory fallback plus a warning banner. |
| 6 | Storage full (many photos) | partial | Save is rolled back and the user is told. No half-written data. |
| 7 | Clickjacking (site embedded in a hidden frame) | possible | App refuses to run inside a frame. |
| 8 | Supply chain (CDN serving altered code) | CDN-dependent | MediaPipe engine is **bundled in this repo** (`lib/mediapipe`) and loaded first. The CDN fallback is version-pinned. The model file is size-checked. |
| 9 | Huge, fake or non-image uploads | could hang | Type and size limits plus a 20 s decode timeout. |

## Bugs fixed (found by automated tests)
- Rapid double-taps on "Finish set" could record extra sets → now recorded once (verified with six fast taps).
- An auto-finish timer from a previous set could end the next set early → set tokens added.
- Closing a workout while the camera was still loading left the **camera turned on** → load is cancelled and the camera is released (verified).
- Flipping the camera started a second detection loop (battery drain) → a single loop is guaranteed.
- The Android **back button** exited mid-workout and lost progress → it now asks first.
- The phone screen went to sleep during workouts → screen wake lock added.
- Raw engine error text was shown to users → replaced with friendly messages.
- Global error handler and render guard → the app never shows a blank screen, and there are recovery options (reload / export / rebuild plan).

## Tests run
- XSS attack via backup import → **0 payloads executed**.
- Inline-script injection under CSP → **blocked**.
- Corrupted JSON, wrong types, blocked storage, full storage → **no crashes**.
- AI engine (WebAssembly) loading under CSP → **works**.
- 500 random taps on a profile, plus 700 random taps and junk input from a new user → **0 errors**.
- Rep counter unit tests (squat, curl, press, partial reps) → correct.

## Remaining risks you should know (not fixable from inside a web page)
1. **Same GitHub Pages account = same origin.** Every repo published at `yourname.github.io/...` shares one origin, so a page from another repo on the *same account* could read this app's localStorage. Only publish trusted code on that account, or use a separate account or a custom domain for FitCoach.
2. **Physical access.** Anyone holding your *unlocked* phone can open the app and see your photos. Use a screen lock. Data is not encrypted at rest; that is the browser's normal behaviour.
3. **Clearing browser data deletes everything.** Use **Me → Export** for backups. Backup files contain your photos, so keep them private.
4. **Malicious browser extensions** can read any site's data. That risk is the same for all websites.
