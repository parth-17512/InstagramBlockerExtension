# Instagram Weekly Blocker — Chrome Extension Specification (`SPEC.md`)

> **Instructions for Coding Agent:** Read this entire file carefully before writing code. Build and verify the extension in **6 sequential stages**, completing one stage cleanly before moving to the next. Always preserve the rules and edge cases below.

---

# Role & Objective
You are a senior Chrome Extension engineer specializing in **Manifest V3 (MV3)**. Build a lightweight, low-complexity, self-control Chrome extension that limits my usage of **Instagram (`instagram.com`)** to **30 minutes per week**.

When the 30-minute weekly budget runs out, Instagram must stay blocked until I earn a **5-minute bonus unlock** by solving **5 coding/ML questions** across **Deep-ML (`https://www.deep-ml.com`)** and/or **Deep-Agnt (`https://deep-agnt.com/problems`)**, verified automatically via commits pushed to my GitHub repository/repositories.

Do not build a backend server or an in-browser quiz engine. Keep the entire project local, clean, vanilla HTML/CSS/JavaScript, and strictly aligned with Manifest V3 rules.

---

# Core Problem & Design Philosophy
- **The Problem:** Standard blockers use daily limits or easy one-click disables. I want a **weekly 30-minute budget** and **productive friction**—if I want extra Instagram time after running out, I have to earn it by actually solving 5 problems.
- **Important Chrome Limitation:** Chrome does **not** allow extensions to intercept or block uninstalling from `chrome://extensions` (`chrome.runtime.setUninstallURL` only runs *after* uninstall). Therefore, the lock protects **access to Instagram**, not the Uninstall button. (Hardening against uninstall/disable will be documented separately via Windows Chrome policies.)
- **Keep Complexity Controlled:** Deep-ML and Deep-Agnt already handle problem grading, and my workflow auto-pushes solved problems to GitHub. The extension simply timestamps when a challenge starts and verifies 5 valid new commits via the GitHub REST API.

---

# Default Configuration & Rules
Create a single centralized `config.js` file (do **NOT** expose editable sliders/reset buttons for these values in the UI):

- **Target Domain:** `instagram.com` (include `www.instagram.com` and subdomains)
- **Weekly Time Limit:** `30 * 60` seconds (30 minutes), resetting every Monday at `00:00` local time
- **Challenge Platforms:**
  - Deep-ML: `https://www.deep-ml.com`
  - Deep-Agnt: `https://deep-agnt.com/problems`
- **Unlock Requirement:** `5` valid new commits across the configured Deep-ML / Deep-Agnt GitHub repository/repositories **after** the challenge start timestamp
- **Bonus Unlock Duration:** `5 * 60` seconds (5 minutes) per completed challenge
- **GitHub Configuration:**
  - `owner`: `"parth-17512"`
  - `repos`: array of `{ name: "<REPO_NAME>", source: "deep-ml" | "deep-agnt", branch: "main", allowedPaths: [] }` (support either 2 separate repos or 1 shared repo with path prefixes)
  - Optional `githubToken`: empty string by default (to handle private repos or bypass the 60 req/hr unauthenticated rate limit using a fine-grained read-only PAT)

---

# Staged Development Plan

Track progress by checking off each stage as it is completed.

- [ ] **Stage 1: MV3 Project Skeleton & Persistent Time Tracking**
  - **Files:** `manifest.json` (MV3), `config.js`, `background.js` (service worker), `storage.js` (helper wrapper around `chrome.storage.local`).
  - **Permissions:** Minimal required permissions (`storage`, `tabs`, `alarms`, `idle`, `declarativeNetRequest` or redirect logic, and host permissions for `instagram.com` and `api.github.com`).
  - **Functionality:**
    - Track active time spent on `instagram.com` **only when** the tab is active, the Chrome window is focused, and the user is not idle (`chrome.idle`).
    - Handle **multiple Instagram tabs** cleanly (count wall-clock elapsed time once, never multiply by tab count).
    - Never rely on in-memory variables or `setInterval` staying alive—persist `lastTickTimestamp`, `weeklyUsedSeconds`, and `weekStartKey` in `chrome.storage.local` and wake up safely using `chrome.alarms` plus tab/window focus listeners.

- [ ] **Stage 2: Weekly Budget & Hard Blocking**
  - **Files:** `blocked.html`, `blocked.css`, `blocked.js`.
  - **Functionality:**
    - Implement automatic weekly reset check (compare current ISO week / Monday `00:00` local key against stored `weekStartKey`; reset `weeklyUsedSeconds` to `0` and clear any stale challenge state on a new week).
    - The instant `weeklyUsedSeconds >= 1800` (and no active bonus unlock exists), block or redirect **all** open and newly opened `instagram.com` tabs to `blocked.html`.
    - Use a clean redirect strategy (`chrome.tabs.update` + optional `declarativeNetRequest` fallback) so even fast reloads cannot sneak onto Instagram.
    - On `blocked.html`, display:
      - Clear message that the 30-minute weekly budget is used up.
      - Next weekly reset countdown.
      - Direct buttons to start a challenge on **Deep-ML** or **Deep-Agnt**.

- [ ] **Stage 3: Challenge Session Flow**
  - **Functionality:**
    - On `blocked.html`, provide a **"Start 5-Question Unlock Challenge"** button (with quick links to both `https://www.deep-ml.com` and `https://deep-agnt.com/problems`).
    - When clicked:
      - Save `challengeStartTimestamp` (UTC ISO-8601 string) and `challengeStatus = "active"` in `chrome.storage.local`.
      - Open Deep-ML / Deep-Agnt in a new tab (do NOT overwrite an already-active `challengeStartTimestamp` accidentally—require an explicit reset with a confirmation/cooldown if the user truly wants to restart).
    - Display the active challenge start time and a **"Verify 5 Commits & Unlock 5 Min"** button on `blocked.html`.

- [ ] **Stage 4: GitHub API Commit Verification Engine**
  - **Files:** `github.js`.
  - **Functionality:**
    - On clicking **"Verify"**, fetch commits from every configured repo in `config.js`:
      `GET https://api.github.com/repos/{owner}/{repo}/commits?since={challengeStartTimestamp}&per_page=100`
    - Include `Authorization: Bearer {token}` header only if `githubToken` is provided.
    - Deduplicate commits by `sha` across repos.
    - **Anti-Cheat Filtering (keep simple but effective):**
      - Verify each commit's timestamp (`commit.author.date` / `commit.committer.date`) is strictly greater than `challengeStartTimestamp`.
      - Reject duplicate commit messages within the same challenge session (normalize case/whitespace).
      - Optionally fetch commit detail (`GET /repos/{owner}/{repo}/commits/{sha}`) for candidate commits to reject **empty or trivial commits** (e.g., `files.length === 0` or `stats.additions < 1`—configurable threshold in `config.js`, default at least 1 meaningful code line changed, excluding README-only/meta updates if `allowedPaths` is set).
      - Store already-redeemed commit SHAs (`redeemedCommitShas`) in `chrome.storage.local` so the same commits can **never** be reused for a second 5-minute unlock.
    - Update UI clearly: show `X / 5 valid commits found` with a breakdown by repo (Deep-ML vs. Deep-Agnt) and short reasons for any rejected commits (e.g., "empty diff", "duplicate message", "already redeemed").
    - **Fail-Closed Policy:** On network error, offline state, or GitHub API rate limit (HTTP `403`/`429`), show a clear error message (with rate-limit reset time from headers) and **keep Instagram blocked**.

- [ ] **Stage 5: 5-Minute Bonus Unlock & Auto-Relock**
  - **Functionality:**
    - When `validCommits.length >= 5`:
      - Record those 5 commit SHAs in `redeemedCommitShas`.
      - Set `bonusRemainingSeconds = 300` (5 minutes) and `bonusActive = true`.
      - Clear `challengeStartTimestamp` and set `challengeStatus = "none"`.
      - Allow navigation to `instagram.com`.
    - Track the 5-minute bonus timer using the exact same active-tab / focused-window / non-idle logic from Stage 1 (persisted in `chrome.storage.local`).
    - Once `bonusRemainingSeconds <= 0`:
      - Set `bonusActive = false`.
      - Immediately redirect all open Instagram tabs back to `blocked.html`.
      - Require a brand-new set of 5 commits for any subsequent unlock.

- [ ] **Stage 6: Minimal Popup Dashboard, Anti-Bypass Hardening & Docs**
  - **Files:** `popup.html`, `popup.css`, `popup.js`, `README.md`.
  - **Popup Dashboard (Read-Only):**
    - Shows remaining weekly budget (out of 30:00), or active bonus time (out of 05:00), or "Blocked".
    - Shows active challenge progress if a challenge is running.
    - **NO** "Add time", "Reset week", "Pause blocker", or "Settings slider" buttons anywhere in the UI.
  - **Documentation (`README.md`):**
    - How to load the unpacked extension in `chrome://extensions` with Developer Mode.
    - Where to configure `config.js` (repo names, optional GitHub fine-grained read-only token).
    - Step-by-step hardening checklist for self-control:
      1. Enable **Allow in Incognito** under `chrome://extensions` -> Details.
      2. Use Windows Registry `URLBlocklist` to block `chrome://extensions` (verify via `chrome://policy`).
      3. Optional note on `ExtensionInstallForcelist` (requires Unlisted Chrome Web Store hosting) and non-admin Windows account.
      4. Backup note for Windows `hosts` file blocking if needed.

---

# Edge Cases Checklist (Must Handle)
1. **MV3 Service Worker Sleep:** Chrome kills idle service workers after ~30 seconds. Persist all timers/timestamps in `chrome.storage.local` and reconstruct state cleanly on every wakeup.
2. **Multiple Instagram Tabs / Split Windows:** Opening 3 Instagram tabs at once must still drain 1 second per real second, not 3.
3. **Unfocused / Minimized Window / Idle PC:** Pause draining time when Chrome is unfocused, another site tab is active, or the user is idle.
4. **Commit Reuse:** Never let the same 5 commits unlock Instagram twice (`redeemedCommitShas`).
5. **Empty / Trivial / Duplicate Commits:** Reject 0-line commits and duplicate commit messages during the same challenge.
6. **Mixed Platforms:** Solving 2 on Deep-ML + 3 on Deep-Agnt must count as `5 / 5` valid commits.
7. **GitHub Rate Limiting & Offline Mode:** Gracefully display HTTP `403`/`429` rate-limit reset time and fail closed (never unlock on error).
8. **Accidental Double-Click on "Start Challenge":** Do not silently wipe an in-progress `challengeStartTimestamp`.
9. **System Restart / Browser Close:** All timers, weekly usage, active challenge timestamps, and redeemed SHAs must survive closing Chrome or rebooting.
10. **Weekly Reset Timing:** If a user is mid-challenge when Monday `00:00` arrives, reset the weekly budget to 30 minutes cleanly and clear the stale challenge state.

---

# Output & Testing Instructions
1. First, print the proposed folder structure and confirm how each stage maps to files.
2. Build all files cleanly with concise comments explaining MV3 state transitions.
3. Provide a short **manual test plan** (temporarily using a 30-second weekly limit, 1-commit threshold, and 20-second bonus unlock via `config.js` so I can verify blocking, Deep-ML/Deep-Agnt verification, anti-cheat rejection, and auto-relock before switching back to `30 min / 5 commits / 5 min`).