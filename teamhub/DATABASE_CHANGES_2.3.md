# Database changes in 2.2 and 2.3 (for Muse)

The Firebase project is `brophy-soccer-app`. This lists every change to the
database, its security rules and Google settings in versions 2.2 (Player Hub)
and 2.3 (Coach Hub), and what someone has to do by hand.

**Short version:** the only database change is three new collections and
their rules. Nothing existing is renamed, moved, migrated or deleted. The
normal deploy (merging to `main`) applies the rules automatically. The one
manual job is the Google sign-in step in section 4, which is not part of
this update.

## 1. New collections (2.3)

All three are team-scoped like everything else: each document carries a
`teamId` (`jvb`, `jva` or `varsity`), and the rules check the caller's team.

### `devItems`: development plan items

One document per goal a coach sets for one player.

| Field | Type | Notes |
|---|---|---|
| `teamId` | string | required |
| `uid` | string | the player's user id; required, can't change after creation |
| `status` | string | `draft`, `reviewed`, `published` or `archived` (anything else is refused) |
| `title` | string | the focus, e.g. "Scan before receiving" |
| `detail` | string | optional |
| `measure` | string | optional, e.g. "3 key passes" |
| `due` | string | optional date `YYYY-MM-DD` |
| `drillIds` | array | reserved, empty for now |
| `createdAt`, `updatedAt` | timestamp | |
| `createdBy`, `updatedBy`, `updatedByName` | string | coach who wrote it |

**Who can do what:**
- Coaches of that team (and the org admin) can read, create, edit and delete.
- A player can read **only their own items, only when `status` is `published`**. Drafts, reviewed and archived items never reach the player's phone.
- Nobody else can read them. Players can't write.

The app's player query filters on `teamId`, `uid` and `status == "published"`. A query without all three is refused by the rules, by design.

### `devPrivate`: private staff notes

One note per player, staff only.

| Field | Type |
|---|---|
| `teamId` | string |
| `uid` | string (the player the note is about) |
| `text` | string |
| `createdAt`, `updatedAt`, `updatedBy`, `updatedByName` | |

Coaches of that team (and the org admin) only. **Players can never read these**, including notes about themselves. Kept in its own collection on purpose, so a private note can never ride along with a published item.

### `filmNotes`: film review notes

| Field | Type | Notes |
|---|---|---|
| `teamId` | string | |
| `gameId` | string | the finished game |
| `opponent` | string | e.g. "vs Mesa Ridge" |
| `minute` | number or null | match minute, 0–130 |
| `uid` | string | the player, or empty for the whole team |
| `topic`, `cue` | string | |
| `videoUrl` | string | optional; only `https://` links are saved |
| `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `updatedByName` | | |

Coaches of that team (and the org admin) only.

## 2. Rules

The new rules sit in `teamhub/firestore.rules`, in the block starting
`// ── Coach Hub (v2.3)`, just above `match /eventAttendance`. They reuse the
existing helpers (`isCoachOf`, `coachCreate`, `coachUpdate`, `coachDelete`,
`isOwner`, `isMemberOf`). No existing rule changed.

They're tested in `teamhub/test/rules/firestore.test.js` under "Coach Hub:
development items, private notes, film notes (v2.3)". Run them with
`npm run test:rules` from `teamhub/` (local emulator only, never touches the
real project). Latest run: 132 passed.

## 3. Indexes and storage

- **Indexes:** none added. The new queries only use exact-match filters, which Firestore handles without a composite index.
- **Storage:** no change.
- **Cloud Functions:** 2.2 changed only the links inside chat push notifications (`/?tab=messages&chat=…` and `&dm=…`). No new functions, triggers or schedules.
- **2.2 (Player Hub):** no database or rules changes.

## 4. Manual step still waiting (not part of this update)

Google sign-in fails on iPhone Safari at **brophy-soccer-app.web.app** and
**brophysoccer.forgedreams.ai** ("missing initial state"). It works at
brophy-soccer-app.firebaseapp.com. To fix it:

1. Google Cloud console → project `brophy-soccer-app` → APIs & Services → Credentials.
2. Open the OAuth 2.0 Web client that Firebase Auth uses ("Web client (auto created by Google Service)").
3. Under **Authorized redirect URIs**, add both:
   - `https://brophy-soccer-app.web.app/__/auth/handler`
   - `https://brophysoccer.forgedreams.ai/__/auth/handler`
4. Save. Tell the developer it's done: the app then needs a one-line change (add those two hosts to `SAME_SITE_AUTH_HOSTS` in `teamhub/src/firebase.js`) so sign-in finishes on whichever address was opened.

Also check that both hosts are in Firebase console → Authentication → Settings → **Authorized domains**.

## 5. Deploying and undoing

- **Deploy:** merging the pull request into `main` runs "Deploy to Firebase", which deploys rules, indexes, storage, hosting and functions together. Don't deploy the rules alone from another repo (the Drill Library site has its own `firestore.rules`, and deploying that one would overwrite these).
- **Undo:** revert the merge commit on `main`; the deploy then puts the previous rules back. The three new collections can stay. With the old rules nobody can read or write them, so nothing leaks. Delete them in the Firebase console only if you want them gone.
- **Turn the coach layout off without a deploy:** on a device, `localStorage.setItem("coachHub", "off")`; for everyone, build with `VITE_COACH_HUB=0`.

## 6. Privacy notes

- Students' development items are visible only to their own team's coaches, the org admin, and (once published) the student.
- Nothing new is public. The gamecast and season pages are unchanged and still show names and jersey numbers only.
- Players' Athlete OS daily log (sleep, soreness, journals) is still stored only on their own phone; coaches can't see it.
