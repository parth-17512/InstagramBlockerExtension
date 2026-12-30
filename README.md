# Instagram Weekly Blocker (Chrome MV3 Extension)

A lightweight, read-only Chrome Manifest V3 extension that limits **Instagram (`instagram.com`)** to **30 minutes per week** (resetting Monday `00:00` local time). Once the weekly budget runs out, Instagram stays blocked until you earn a **5-minute bonus unlock** by solving **5 coding/ML problems** on **Deep-ML** and/or **Deep-Agnt**, verified automatically via GitHub commits.

> **How it was built:** Developed using a **spec-driven, 6-stage agent workflow** (see [project_specification.md](project_specification.md)) — building and manually verifying one stage at a time (persistent MV3 tracking → hard blocking → challenge flow → GitHub API verification → bonus unlock & auto-relock → read-only dashboard & hardening docs).

---

## Coding Platforms Used (Deep-ML & Deep-Agnt)

This extension pairs productive friction with two focused AI/ML practice platforms. Whether you're an **aspiring AI/ML engineer** building fundamentals or a **senior AI/ML engineer** sharpening your understanding of how production systems actually work under the hood, both platforms are great places to practice:

- **[Deep-ML](https://www.deep-ml.com)** — Hands-on machine learning and deep learning coding problems focused on implementing core math, algorithms, and model components from scratch (rather than just calling high-level libraries).
- **[Deep-Agnt](https://deep-agnt.com/problems)** — Focused coding problems around AI agents, LLM workflows, and modern applied AI system building.

### Required Setup on Both Platforms
1. Create a free account on **[Deep-ML](https://www.deep-ml.com)** and/or **[Deep-Agnt](https://deep-agnt.com/problems)**.
2. Connect your GitHub account in their settings and **enable the auto-push feature**, so every solved problem is automatically committed and pushed to your GitHub repository.
3. Put those repository name(s) in `config.js` so this extension can automatically verify your new commits and unlock your 5-minute Instagram bonus.

---

## Folder Structure

```text
InstagramBlockerExtension/
├── manifest.json   # MV3 manifest, permissions, popup, DNR web accessible resources
├── config.js       # Centralized rules, limits, platform URLs, and GitHub settings
├── storage.js      # chrome.storage.local wrapper & Monday 00:00 week-key helper
├── background.js   # Service worker: time tracking, weekly reset, DNR blocking, bonus relock
├── github.js       # GitHub REST API commit fetcher & anti-cheat validator
├── blocked.html    # Blocked page + challenge flow UI
├── blocked.css     # Styles for blocked.html
├── blocked.js      # Countdown, challenge start/restart, GitHub verify & unlock logic
├── popup.html      # Read-only status dashboard popup
├── popup.css       # Styles for popup.html
├── popup.js        # Live read-only budget/bonus/challenge display
└── README.md       # Setup, hardening checklist, and manual test plan
```

---

## 1. Load the Unpacked Extension

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this project folder (`d:\PROJECTS\InstagramBlockerExtension`).
5. Click the puzzle-piece icon in the toolbar and pin **Instagram Weekly Blocker**.

---

## 2. Configure `config.js`

First, copy `config.example.js` to `config.js` (`config.js` is gitignored so your token is never committed).

All limits and GitHub settings live in `config.js` (intentionally not editable from the UI):

- `WEEKLY_LIMIT_SECONDS`: `30 * 60` (30 minutes)
- `UNLOCK_COMMIT_COUNT`: `5` valid commits
- `BONUS_UNLOCK_SECONDS`: `5 * 60` (5 minutes)
- `MIN_COMMIT_ADDITIONS`: `1` (minimum added lines per commit to reject empty/trivial commits)
- `GITHUB.owner`: `"parth-17512"`
- `GITHUB.repos`: Array of `{ name, source: "deep-ml" | "deep-agnt", branch, allowedPaths }`
- `GITHUB.token`: Optional fine-grained read-only Personal Access Token (`github_pat_...`) to avoid the 60 req/hr unauthenticated GitHub rate limit or access private repositories.

### Creating a Fine-Grained Read-Only GitHub Token
1. Go to GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Public repos only:** Select **Public repositories** under Repository access and generate the token (gives 5,000 req/hr).
3. **Private repos:** Select **Only select repositories**, choose your repo(s), then under **Permissions → + Add permissions** choose **Contents → Read-only**.
4. Paste the token into `GITHUB.token` in `config.js` and reload the extension in `chrome://extensions`.

> **Security Note:** Never commit `config.js` to a public repository while it contains your personal access token.

---

## 3. Anti-Bypass Hardening Checklist (Self-Control)

Chrome does **not** allow extensions to block uninstalling from `chrome://extensions`. Use these OS/browser controls to add friction against disabling or bypassing the blocker:

1. **Allow in Incognito**
   - Go to `chrome://extensions` → **Details** on Instagram Weekly Blocker → turn ON **Allow in Incognito**.
2. **Block `chrome://extensions` via Windows Registry Policy**
   - Create a Registry value under:
     `HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Google\Chrome\URLBlocklist`
     (or `HKEY_CURRENT_USER\SOFTWARE\Policies\Google\Chrome\URLBlocklist` for your user only).
   - Add a String Value named `1` with data `chrome://extensions`.
   - Restart Chrome and verify the policy appears at `chrome://policy`.
3. **Optional Stronger Enforcement**
   - Force-installing the extension via `ExtensionInstallForcelist` requires hosting it (e.g., Unlisted) on the Chrome Web Store.
   - Using a standard (non-admin) Windows account prevents easily undoing Registry policies.
4. **Backup Note: Windows `hosts` File**
   - As an emergency fallback, `C:\Windows\System32\drivers\etc\hosts` can map `instagram.com` and `www.instagram.com` to `127.0.0.1` (requires Administrator privileges).

---

## 4. Manual Test Plan (Fast End-to-End Verification)

To verify the full lifecycle quickly before daily use:

1. Temporarily set in `config.js`:
   - `WEEKLY_LIMIT_SECONDS: 30` (30 seconds)
   - `UNLOCK_COMMIT_COUNT: 1` (1 commit)
   - `BONUS_UNLOCK_SECONDS: 20` (20 seconds)
2. Reload the extension in `chrome://extensions`.
3. Open `https://www.instagram.com` and stay active on the tab for ~30 seconds:
   - Verify the popup counts down live (`Weekly Remaining`).
   - Verify that at `00:00`, Instagram redirects automatically to `blocked.html`.
   - Verify fast reloads (`F5` / `Ctrl+R`) cannot sneak onto Instagram.
4. On `blocked.html`, click **Start 5-Question Unlock Challenge**:
   - Confirm Deep-ML opens and `challengeStartTimestamp` is saved.
   - Double-click / reload `blocked.html` and confirm the timestamp is **not** overwritten.
5. Verify GitHub checking & anti-cheat:
   - Push a valid commit (or set an older `challengeStartTimestamp` via DevTools) and click **Verify**.
   - Confirm duplicate messages and empty diffs are rejected with clear reasons.
   - Confirm the valid commit unlocks the **Bonus** countdown and opens Instagram.
6. Stay on Instagram for ~20 seconds:
   - Confirm the bonus timer counts down only while focused/active/non-idle.
   - Confirm it auto-relocks back to `blocked.html` at `00:00`.
   - Confirm the redeemed commit SHA cannot be reused (`"already redeemed"`).
7. Restore `config.js` back to production values (`30 * 60` / `5` / `5 * 60`), clear test storage (`chrome.storage.local.clear()` in the service worker console), and reload the extension.
