# Friends Split

Static site (GitHub Pages) + Firebase Firestore for the shared data. No SQL, no server, no build step.

| File | What it does |
|---|---|
| index.html, styles.css | The pages and their look |
| app.js | Forms, History, Matrix, Settle up |
| calc.js | All the split math |
| store.js | Saves to Firestore (or the browser in demo mode) |
| config.js | **The only file you need to edit** |
| firestore.rules | Paste into the Firebase console |

## Setup

### A. Firebase
1. https://console.firebase.google.com > create a project (Analytics not needed).
2. Project overview > add a **Web app** (`</>` icon). Skip Firebase Hosting.
3. Copy `apiKey`, `authDomain`, `projectId`, `appId` into `config.js`.
4. Open **Firestore Database** > Create database > Standard edition, location `asia-south1` (Mumbai), **production mode**.
5. **Rules** tab: replace everything with the contents of `firestore.rules` > **Publish**.

### B. GitHub Pages
1. Create a new public repository, e.g. `friends-split`.
2. Add file > Upload files > drag in all these files (index.html must be at the top level) > Commit.
3. Settings > Pages > Source: **Deploy from a branch** > `main`, `/ (root)` > Save.
4. After a minute or two open `https://YOUR-USERNAME.github.io/friends-split/`.

### C. Share
1. Press **Create new group** ONCE.
2. Press **Copy link** and send that full link (it ends in `?g=...`) to everyone.

## Using it
- **Add**: choose payer, split type and people. The green box previews who owes what.
- **History**: edit or delete anything; download a CSV backup.
- **Matrix**: row person owes column person (expenses only).
- **Settle up**: net amount per pair. **Mark paid** records a full or part payment (change the amount).
  To undo a payment, delete it in History.

## Good to know
- There is no login. Anyone with the full link can view, add, edit and delete. Keep it in your private chat.
- Don't commit the group link to the repository. The Firebase config values are meant to be in web pages; the rules control access.
- Wait for the status to say **Synced** before closing the page, especially on weak internet.
- To add a person, add a line in `config.js`. Never change an existing `id`.
- Opened by double-clicking index.html it will not run. Use GitHub Pages, or `python3 -m http.server` in this folder.
