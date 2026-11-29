# 💪 FitCoach AI: free personal gym trainer in your browser

An AI fitness coach that watches your posture through the camera, counts your reps, corrects your form, builds a workout plan and a diet plan for your goal, and tracks weekly progress photos.

**It's 100% free.** It uses no paid APIs, no server and no login. Everything runs on your device, and your data stays in your browser's local storage.

## ✨ Features

| | |
|---|---|
| 📷 **AI posture coach** | Uses MediaPipe Pose (free and on-device) to count reps, measure joint angles, catch partial reps and call out form mistakes ("Hips sagging", "Keep elbows pinned", "Go deeper") with voice and beeps. It tracks 40+ exercises. |
| 🧠 **Smart onboarding** | Asks for your goal, body stats, where you train (home / gym / outdoor / travel), your equipment (none, dumbbells, bands, pull-up bar, kettlebell, bench), level, days per week, session length, injuries and food preferences. |
| 🏋️ **Personal workout plan** | Weekly split (full body / upper-lower / push-pull-legs) sized to fit your session time. Sets, reps, rest and **estimated time per set and per workout**. |
| ⏱ **Guided sessions** | Warm-up, then each exercise with a set timer, then an automatic rest countdown, then cool-down. Voice coach included. |
| 📈 **Auto progression** | When you finish every set with good form, you get +1 rep next time. After that, it tells you to go heavier. |
| 🥗 **Diet plan** | Calories and macros (Mifflin-St Jeor), plus a 7-day meal plan: vegan / veg / egg / non-veg, Indian or global, with allergy filters. Portions scale to hit your target. |
| 📸 **Weekly check-ins** | Photo, weight and waist each week, with a reminder when one is due. Before-vs-now comparison and a weight chart. |
| 👥 **Multiple people** | Each person on the same device gets their own profile, plan and progress. |
| 💾 **Backup** | Export or import your data as a JSON file. |

## 🚀 Put it on GitHub Pages (5 minutes)

1. Create a GitHub account at github.com if you don't have one.
2. Click **New repository**. Name it e.g. `fitcoach`, make it **Public**, then click **Create repository**.
3. Click **"uploading an existing file"** and drag in **everything in this folder, including the `lib` folder** (`index.html`, `app.js`, `pose.js`, `data.js`, `style.css`, `manifest.json`, `icon.svg`, `README.md`, `SECURITY.md`, `lib/`). Then click **Commit changes**. The largest file is about 9.4 MB, which is under GitHub's 25 MB web-upload limit.
4. Go to **Settings → Pages**. Under *Branch*, choose `main` and `/ (root)`, then click **Save**.
5. Wait about 1 minute. Your app will be live at:
   `https://YOUR-USERNAME.github.io/fitcoach/`
6. Open that link on your phone. In Chrome, tap ⋮ → **Add to Home screen**. In Safari, tap Share → **Add to Home Screen**. Now it works like an app.

Share the link with friends. Each person's data stays on their own phone.

> The camera only works over **https** (GitHub Pages gives you that) or on `localhost`. Opening `index.html` directly from your file manager will not allow camera access.

## 📷 Camera tips for accurate tracking
- Put the phone **2–3 m away** at about waist height, with your **whole body in frame**.
- Use a **side view** for squats, push-ups, lunges, deadlifts / RDLs, bridges, planks and rows.
- Use a **front view** for curls, shoulder presses, lateral raises, jumping jacks, high knees and pulldowns.
- Have good light in front of you, a plain background and fitted clothes.
- The first time, the AI model (~5 MB) downloads from a free CDN. After that, the browser caches it.

## 🔒 Privacy & security
See **SECURITY.md** for the full audit: attacks tested, fixes made and remaining risks.

- Video is processed **on your device** and is never uploaded.
- Profile, plan, workouts and photos are saved in **this browser's localStorage** (about 5 MB, which is roughly 60–80 weekly photos). Photos are compressed automatically.
- Clearing browser data deletes everything, so use **Me → Export** regularly.

## 🛠 Tech
Plain HTML/CSS/JavaScript with no build step. Pose detection uses [`@mediapipe/tasks-vision`](https://www.npmjs.com/package/@mediapipe/tasks-vision) v0.10.14 (Apache-2.0), **bundled in `lib/mediapipe`**, with a pinned jsDelivr copy as backup. The pose model is downloaded from Google's official MediaPipe host.
*Optional, fully self-hosted:* download `pose_landmarker_lite.task` from Google's MediaPipe models page and put it in `lib/mediapipe/`. The app uses it automatically.

Files:
- `data.js`: exercise library and meal database. Edit it to add your own.
- `pose.js`: camera, pose model and rep/form trackers (joint-angle state machines).
- `app.js`: onboarding, plan generator, diet engine, sessions, progress and storage.

## ⚠️ Disclaimer
FitCoach gives general fitness and nutrition guidance. It is not medical advice. If you have a health condition, an injury or you're pregnant, talk to a doctor before starting. Stop any exercise that causes pain.
