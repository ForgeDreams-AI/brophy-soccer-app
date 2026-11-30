# Deploy Plan — Brophy Soccer (for the deploying agent)

> **Routine deploys (everything after the first deploy):** push to `main`.
> `.github/workflows/deploy.yml` runs lint, unit tests, the functions tests
> and the build, then deploys rules, indexes, hosting and Cloud Functions to
> `brophy-soccer-app` (see `docs/AUTO_DEPLOY.md`). Before pushing, run locally
> from `teamhub/`: `npm run lint`, `npm test`, `(cd functions && npm test)`,
> `npm run build`, and `npm run test:rules` when `firestore.rules` changed.
> A routine deploy must not include a data migration; if one is needed, use
> steps 2 (backup) and 8 (migration) below by hand first.
> The numbered steps below are the original **first deploy / rollback**
> runbook for PR #1 and are kept for rollback reference.

You are deploying PR #1 (branch `claude/full-app-walkthrough-audit-ytqu45`) of `ForgeDreams-AI/brophy-soccer-app` to the Firebase project **`brophy-soccer-app`**.

- Follow the steps **in order**.
- Stop and report if any check fails. Do not skip a step or improvise around a failure.
- Every command runs from `teamhub/` unless it says otherwise.

## 0. What you need

| Need | Check |
|---|---|
| Node 22+, npm, Java 21 (for the rules tests) | `node -v`, `java -version` |
| Firebase CLI logged in as an **owner/editor** of `brophy-soccer-app` | `npx -y firebase-tools@14 login` then `npx -y firebase-tools@14 projects:list` shows `brophy-soccer-app` |
| gcloud logged in with the same account | `gcloud auth login` then `gcloud config set project brophy-soccer-app` |
| Application Default Credentials (for the migration script in step 8) | `gcloud auth application-default login` |
| The project is on the **Blaze** plan (Cloud Functions need it) | Firebase console → Usage and billing |

## 1. Get the code and verify it

```bash
git fetch origin claude/full-app-walkthrough-audit-ytqu45
git checkout claude/full-app-walkthrough-audit-ytqu45
cd teamhub
npm ci && (cd functions && npm ci)
npm run lint                 # must print no errors
npm run build                # must succeed
npm test                     # Vitest: all pass
(cd functions && npm test)   # node --test: all pass
npm run test:rules           # emulators: all pass (62 tests at time of writing)
```

**Stop if anything fails.**

## 2. Back up Firestore (rollback safety)

**Where backups go: `gs://brophy-soccer-app-backups/firestore-backups/`.**

This bucket is in **us-central1**, the same region as the Firestore database. Firestore can only export to a bucket in `us` or `us-central1`, so the Storage bucket (`brophy-soccer-app.firebasestorage.app`) **cannot** be used: it is in us-east1 and the export fails.

1. **Confirm the bucket and its region:**
   ```bash
   gcloud storage buckets describe gs://brophy-soccer-app-backups --project brophy-soccer-app --format="value(location)"
   ```
   - **Expected:** `US-CENTRAL1`.
   - If the bucket doesn't exist, create it in the same region (a multi-region `US` bucket would also work):
     ```bash
     gcloud storage buckets create gs://brophy-soccer-app-backups --project brophy-soccer-app --location=us-central1 --uniform-bucket-level-access
     ```
2. **Take a fresh backup right before deploying the rules:**
   ```bash
   gcloud firestore export gs://brophy-soccer-app-backups/firestore-backups/$(date +%Y-%m-%d-%H%M) --project brophy-soccer-app
   ```
   - Wait until it reports success.
   - Note the full backup path in your report. You need it for **Rollback → Data**.
3. **Earlier restore point:** `gs://brophy-soccer-app-backups/firestore-backups/2026-11-20` was taken during the first deploy attempt, before anything was deployed. Keep it. Still take the fresh backup above, so the rollback point matches the data at deploy time.

## 3. Deploy security rules (Firestore + Storage)

```bash
npx -y firebase-tools@14 deploy --only firestore:rules,storage --project brophy-soccer-app
```

Expect "Deploy complete!".

What changes:
- Sign-up is invite-only, enforced server-side.
- The drill library becomes signed-in-only.
- Poll votes become private.
- Coaches can no longer edit other users' profiles.
- Team-scoped settings, plus tighter Storage paths.

## 4. Deploy indexes, then WAIT

```bash
npx -y firebase-tools@14 deploy --only firestore:indexes --project brophy-soccer-app
```

1. If the CLI asks whether to **delete indexes that aren't in the file**, answer **yes**. They are dead indexes for removed features (`nutritionTargets`, `attendance`, `attendanceReasons`, `scheduled.runAt`, `users.firstName`).
2. Poll until every composite index is `READY`:
   ```bash
   gcloud firestore indexes composite list --project brophy-soccer-app --format="table(name.basename(),state)"
   ```
3. **Do not continue until none are `CREATING`.** The new chat window query and the scheduler queries fail without them.

## 5. Deploy Cloud Functions

```bash
npx -y firebase-tools@14 deploy --only functions --project brophy-soccer-app
```

- If asked to **delete `sendPushNotification`**, answer **yes**. It was replaced and is unused.
- New functions:
  - `onPushNotificationCreated`: instant "Send now".
  - `onPollVoteWritten`: private poll tallies.
- Changed function: `runScheduled` (bounded queries, once-a-day wellness pass, retry cap).
- Check: `npx -y firebase-tools@14 functions:list --project brophy-soccer-app` lists `onPushNotificationCreated`, `onPollVoteWritten` and `onLibraryItemCreated`, and not `sendPushNotification`.
- The `api` function (food search) needs a secret first, so it is deployed in step 9. If this step complains that `USDA_API_KEY` is missing, do step 9.1 first, then rerun this step.

## 6. Turn on Storage CORS (fixes blank pictures in practice PDFs)

```bash
gcloud storage buckets update gs://brophy-soccer-app.firebasestorage.app --cors-file=cors.json
```

Verify the header now appears. Take any drill image URL, for example from the Firebase console → Storage → `drills/` → a file → "Access token" link:

```bash
curl -s -o /dev/null -D - -H "Origin: https://brophy-soccer-app.web.app" "<that download URL>" | grep -i access-control-allow-origin
```

**Expected:** `access-control-allow-origin: *`. Before this step there is no such header, which is exactly why PDF pictures came out blank.

## 7. Audit existing org admins (the old rules let anyone self-promote)

1. Firebase console → Firestore → `users` → filter `role == orgAdmin`.
2. **List every result in your report (name + email). Do not change anything.** Batman confirms which ones are legitimate.

## 8. Migrate old poll votes to private

```bash
cd functions
GOOGLE_CLOUD_PROJECT=brophy-soccer-app node scripts/migrate-poll-votes.js --dry-run
GOOGLE_CLOUD_PROJECT=brophy-soccer-app node scripts/migrate-poll-votes.js
cd ..
```

- The script reports how many votes and polls it moved. It is idempotent: a second run moves 0.

## 9. Deploy the website (frontend) — Firebase Hosting

**Confirmed 2026-11-21:** the live app is on **Firebase Hosting** at **https://brophy-soccer-app.web.app**, not Cloudflare.
- Merging to `main` does **not** update the website. It only changes when you run `firebase deploy --only hosting`.
- The Cloudflare files (`wrangler.toml`, `worker/`) are unused.
- `BrophySoccer.forgedreams.ai` doesn't resolve publicly right now. Connecting it is optional: Firebase console → Hosting → Add custom domain.

Run these from `teamhub/` on the merged `main`:

1. **Food-search key.** The old USDA key was public in the app, so treat it as leaked.
   1. Get a **new** free key at https://fdc.nal.usda.gov/api-key-signup.html.
   2. Store it in Secret Manager. The CLI prompts you to paste the key; never put it in a file or in git:
      ```bash
      npx -y firebase-tools@14 functions:secrets:set USDA_API_KEY --project brophy-soccer-app
      ```
2. **Deploy food search.** The org blocks public functions, so the `api` HTTP function was replaced (2026-11-21) by **`onFoodSearch`**, a Firestore trigger that isn't public. Run:
   ```bash
   npx -y firebase-tools@14 deploy --only functions --project brophy-soccer-app
   ```
   - When asked to **delete the `api` function**, answer **yes**.
   - Turn on automatic clean-up of old search requests:
     ```bash
     gcloud firestore fields ttls update expireAt --collection-group=foodSearches --enable-ttl --project brophy-soccer-app
     gcloud firestore fields ttls update expireAt --collection-group=usdaCache --enable-ttl --project brophy-soccer-app
     ```
   - Deploy the new rules (they add `foodSearches` and `usdaCache`):
     ```bash
     npx -y firebase-tools@14 deploy --only firestore:rules --project brophy-soccer-app
     ```
3. **Build and deploy the website:**
   ```bash
   git checkout main && git pull
   npm ci && npm run build
   npx -y firebase-tools@14 deploy --only hosting --project brophy-soccer-app
   ```
4. **Check it's the new version:**
   - `https://brophy-soccer-app.web.app/version.json` shows a new `build` number. The old one was `1795224129750`.
   - In the app: Chat has "Load older messages", and Train has a **Documents** card.
5. **Check food search:** in the app, Train → Nutrition → Log → type "chicken breast".
   - Packaged foods (Open Food Facts) appear right away.
   - USDA whole foods (for example "Chicken, broiler, breast…") appear about 1–3 seconds later.
   - If no USDA results ever appear, check the function's logs with `npx -y firebase-tools@14 functions:log --only onFoodSearch`. "USDA_API_KEY is not set" means step 9.1 was skipped.
6. **Custom domain `brophysoccer.forgedreams.ai`.** The Cloudflare DNS side was done by Claude on 2026-11-21:
   - an `A` record → `199.36.158.100`, DNS only (not proxied)
   - a `TXT` record `hosting-site=brophy-soccer-app`
   
   Muse does the Firebase side:
   1. Firebase console → **Hosting** → **Add custom domain** → `brophysoccer.forgedreams.ai`. Leave "redirect to an existing website" unticked.
   2. If Firebase asks for DNS records **different** from the two above, post them in the Claude chat **exactly as shown** (type, host/name, value). Claude adds them in Cloudflare. Muse has no Cloudflare access.
   3. Wait until Firebase shows **Connected**. The certificate can take up to about an hour.
   4. Firebase console → **Authentication** → **Settings** → **Authorized domains** → **Add** `brophysoccer.forgedreams.ai`. Without this, sign-in on the new domain fails.
7. **Report:**
   - the new build number
   - whether the `api` function deployed
   - the food-search result

## 10. Smoke test (production)

Use real accounts, or ask Batman/Anthony to do these. Record pass/fail for each:

1. **Uninvited Google account:** sign-in is refused with "isn't on the team roster".
2. **Invite link:** a new player signs up via `/?invite=CODE` and lands on the right team; the link's uses go up by 1.
3. **Coach → Home → Send notification → Send now:** the push arrives within a few seconds.
4. **Chat:** send a message; it appears for a teammate; the box grows to 5 lines then scrolls.
5. **Poll:** a player sees totals only; the coach's "See who voted" lists names.
6. **Practice → Export / PDF:** drill pictures appear in the PDF.
7. **Diagram board:** Neutral player, Blank field, Sections (cols × rows), Line / Dashed line all work and save.
8. **E-signature:**
   - The coach uploads a test document.
   - A player opens it, types their name, draws a signature, ticks the agreement and taps Sign.
   - The coach's "Who" list shows the name, email, time and signature image, and "Download signature log (CSV)" works.
   - The player can't sign twice.
9. **Train → Documents:**
   - A coach shares a PDF ("All teams", Notify on) and a Google Drive link ("<team> only").
   - Players get the push and can open the PDF.
   - A player on another team doesn't see the team-only link, and players have no Share button.
10. **Food search:** typing "chicken" in the food log shows USDA results, not only packaged products.
11. **Wellness check-in after 5 PM Arizona time:** it shows on the coach's list for *today*.
12. **The Drill Library website** (`brophy-drill-library.web.app`) still loads drills for a **signed-in** user. Drills are no longer public. If the site shows drills before sign-in, it needs a sign-in gate; report it.

## 11. Shrink the git repository — ✅ DONE 2026-11-21

**Done by Claude after Muse's backup.**
- The history of `main` and the PR #3 branch was rewritten without the WAVs and force-pushed. A fresh clone is about **24 MB**; it was about 58 MB.
- Today's files are byte-for-byte unchanged; only the history changed.
- **Everyone with an old clone (Anthony, Muse, any agent) must delete it and clone again.** Pulling into an old clone brings the WAVs back.
- Keep Muse's mirror backup until everyone has confirmed things are fine.
- The steps below are kept for reference only. **Do not run them again.**

**What this does and why:**
- About 89 MB of intermediate WAV audio was committed in `videos/walkthrough/`. PR #1 removes it from the files and gitignores it, but it is still in the git **history**, so every clone downloads it (`.git` is about 57 MB).
- Removing it from history rewrites every commit hash and needs a **force-push to all branches**. Every collaborator must re-clone afterwards.
- The audio isn't lost. Each WAV has an MP3 next to it, and `videos/walkthrough/README.md` has the commands to rebuild them.

**Batman approved this (2026-11-21), with this order:**
1. Finish steps 0–10 and merge PR #1.
2. **The deploy agent makes the backup (step 11.1 below) on its own machine, and confirms.**
3. Batman tells the Claude Code session, which does the rewrite (11.2–11.3).

**Deploy agent: do only 11.1, then report the backup folder path and size, and stop.** Don't run 11.2–11.3 unless Batman tells you to.

1. **Full backup first (deploy agent):**
   ```bash
   git clone --mirror https://github.com/ForgeDreams-AI/brophy-soccer-app.git brophy-backup-$(date +%Y%m%d).git
   du -sh brophy-backup-*.git   # report this
   ```
   Keep this folder until everyone confirms things are fine. It is a complete copy, including the WAVs.
2. **Rewrite:**
   ```bash
   pip install git-filter-repo
   git clone https://github.com/ForgeDreams-AI/brophy-soccer-app.git brophy-clean && cd brophy-clean
   git fetch origin '+refs/heads/*:refs/remotes/origin/*'
   for b in $(git branch -r | grep -v HEAD | sed 's#origin/##'); do git branch -f "$b" "origin/$b"; done
   git filter-repo --force --path-glob 'videos/walkthrough/*.wav' --path-glob 'videos/walkthrough/sections/*.wav' --invert-paths
   git count-objects -vH   # size-pack should now be ~10 MB
   ```
3. **Push the rewritten history.** If GitHub branch protection blocks force-pushes to `main`, a repo admin must allow them temporarily.
   ```bash
   git remote add origin https://github.com/ForgeDreams-AI/brophy-soccer-app.git
   git push --force --all origin && git push --force --tags origin
   ```
4. **Tell everyone (Anthony, any agents) to delete their local copy and re-clone.** Pulling into an old clone would bring the WAVs back.
5. GitHub keeps unreferenced objects for a while. For immediate removal, ask GitHub Support to run garbage collection on the repo.
6. Report the before/after `size-pack`.

## Rollback

"Before" means the last `main` commit before PR #1: *"DMs can send photos/videos/files privately; DM push bodies"*. It is found by its message, not its ID, so these steps still work after the step 11 history rewrite, which changes every commit ID:

```bash
PRE=$(git log origin/main --format=%H -n1 --grep='^DMs can send photos/videos/files privately; DM push bodies')
echo "$PRE"   # must print one commit id
```


- **Rules:**
  ```bash
  git checkout "$PRE" -- firestore.rules storage.rules
  npx -y firebase-tools@14 deploy --only firestore:rules,storage --project brophy-soccer-app
  ```
  Then `git checkout -- .` to restore the files.
- **Functions:** redeploy from the previous commit (`git checkout "$PRE" -- functions && npx -y firebase-tools@14 deploy --only functions`).
- **Data:** last resort, because it overwrites changes made since the backup. Use the path noted in step 2:
  ```bash
  gcloud firestore import gs://brophy-soccer-app-backups/firestore-backups/<YYYY-MM-DD-HHMM> --project brophy-soccer-app
  ```
  The older restore point is `gs://brophy-soccer-app-backups/firestore-backups/2026-11-20`.
- **Frontend:** Firebase console → Hosting → Release history → "Roll back" on the previous release. Or, from a checkout of the pre-PR commit (`git checkout "$PRE"`), run `npm ci && npm run build && npx -y firebase-tools@14 deploy --only hosting`.

## Report back

For each step, give:
- the step number
- ✅ or ❌
- any output that matters, including:
  - the backup path
  - the index states
  - the function list
  - the CORS header
  - the migration counts
  - the hosting type
  - the org-admin list
  - the smoke-test results
