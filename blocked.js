import { CONFIG } from "./config.js";
import { verifyChallengeCommits } from "./github.js";
import { getState, setState } from "./storage.js";

const RESTART_COOLDOWN_MS = 60 * 1000; // 60-second cooldown before allowing restart

const statusBadgeEl = document.getElementById("status-badge");
const headlineEl = document.getElementById("headline");
const subtextEl = document.getElementById("subtext");
const usageDisplayEl = document.getElementById("usage-display");
const resetCountdownEl = document.getElementById("reset-countdown");
const deepMlBtn = document.getElementById("btn-deep-ml");
const deepAgntBtn = document.getElementById("btn-deep-agnt");

const challengeBoxEl = document.getElementById("challenge-box");
const unlockedActionsEl = document.getElementById("unlocked-actions");
const challengeIdleView = document.getElementById("challenge-idle-view");
const challengeActiveView = document.getElementById("challenge-active-view");
const challengeStartDisplayEl = document.getElementById(
  "challenge-start-display"
);
const startChallengeBtn = document.getElementById("btn-start-challenge");
const verifyChallengeBtn = document.getElementById("btn-verify-challenge");
const restartChallengeBtn = document.getElementById("btn-restart-challenge");
const verifyFeedbackEl = document.getElementById("verify-feedback");

// Ensure platform links always match config.js
deepMlBtn.href = CONFIG.CHALLENGE_PLATFORMS.deepMl;
deepAgntBtn.href = CONFIG.CHALLENGE_PLATFORMS.deepAgnt;

/**
 * Formats seconds as MM:SS.
 * @param {number} totalSeconds
 * @returns {string}
 */
function formatMMSS(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Computes the next Monday 00:00 local time Date.
 * @param {Date} [now]
 * @returns {Date}
 */
function getNextMondayMidnight(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = next.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const daysUntilNextMonday = day === 0 ? 1 : 8 - day;
  next.setDate(next.getDate() + daysUntilNextMonday);
  return next;
}

/**
 * Formats a millisecond duration as "Xd Xh Xm Xs".
 * @param {number} ms
 * @returns {string}
 */
function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

/**
 * Formats a UTC ISO-8601 timestamp into a readable local date/time string.
 * @param {string} isoString
 * @returns {string}
 */
function formatLocalTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Displays a plain status message in the feedback area.
 * @param {string} message
 * @param {"neutral" | "error" | "success"} [variant]
 */
function showFeedback(message, variant = "neutral") {
  verifyFeedbackEl.className = "feedback-box";
  if (variant !== "neutral") {
    verifyFeedbackEl.classList.add(variant);
  }
  verifyFeedbackEl.textContent = message;
  verifyFeedbackEl.hidden = false;
}

/**
 * Renders the structured commit verification result safely using DOM nodes.
 * @param {Awaited<ReturnType<typeof verifyChallengeCommits>>} result
 */
function renderVerificationResult(result) {
  if (!result.ok) {
    showFeedback(result.error, "error");
    return;
  }

  const validCount = result.validCommits.length;
  const required = result.requiredCount;
  const enough = validCount >= required;

  verifyFeedbackEl.className = "feedback-box";
  if (enough) {
    verifyFeedbackEl.classList.add("success");
  }
  verifyFeedbackEl.replaceChildren();

  const summaryEl = document.createElement("div");
  summaryEl.className = "verify-summary";
  summaryEl.textContent = enough
    ? `${validCount} / ${required} valid commits verified — ${formatMMSS(CONFIG.BONUS_UNLOCK_SECONDS)} bonus unlocked!`
    : `${validCount} / ${required} valid commits found.`;
  verifyFeedbackEl.appendChild(summaryEl);

  const breakdownEl = document.createElement("div");
  breakdownEl.className = "verify-breakdown";
  const deepMlCount = result.breakdown["deep-ml"] || 0;
  const deepAgntCount = result.breakdown["deep-agnt"] || 0;
  breakdownEl.textContent = `Deep-ML: ${deepMlCount} • Deep-Agnt: ${deepAgntCount}`;
  verifyFeedbackEl.appendChild(breakdownEl);

  if (result.rejectedCommits.length > 0) {
    const rejectedWrap = document.createElement("div");
    rejectedWrap.className = "verify-rejected";

    const title = document.createElement("div");
    title.className = "verify-rejected-title";
    title.textContent = `Rejected (${result.rejectedCommits.length}):`;
    rejectedWrap.appendChild(title);

    const list = document.createElement("ul");
    list.className = "verify-list";
    for (const commit of result.rejectedCommits) {
      const li = document.createElement("li");
      const shortSha = commit.sha.slice(0, 7);
      const reasonSpan = document.createElement("span");
      reasonSpan.className = "verify-reason";
      reasonSpan.textContent = commit.reason;
      li.append(`${shortSha} "${commit.message}" — `, reasonSpan);
      list.appendChild(li);
    }
    rejectedWrap.appendChild(list);
    verifyFeedbackEl.appendChild(rejectedWrap);
  }

  verifyFeedbackEl.hidden = false;
}

async function renderState() {
  const state = await getState();
  const limit = CONFIG.WEEKLY_LIMIT_SECONDS;
  const used = Math.min(limit, state.weeklyUsedSeconds);
  usageDisplayEl.textContent = `${formatMMSS(used)} / ${formatMMSS(limit)}`;

  const isBlocked =
    state.weeklyUsedSeconds >= CONFIG.WEEKLY_LIMIT_SECONDS &&
    !state.bonusActive;

  if (state.bonusActive) {
    statusBadgeEl.textContent = "Bonus Unlocked";
    statusBadgeEl.classList.add("unlocked");
    headlineEl.textContent = "Bonus Unlock Active";
    subtextEl.textContent = `You have ${formatMMSS(state.bonusRemainingSeconds)} of bonus time remaining. It only drains while you are actively viewing Instagram.`;
    usageDisplayEl.textContent = `${formatMMSS(state.bonusRemainingSeconds)} left`;
    unlockedActionsEl.hidden = false;
    challengeBoxEl.hidden = true;
    return;
  }

  unlockedActionsEl.hidden = isBlocked;
  challengeBoxEl.hidden = !isBlocked;

  if (!isBlocked) {
    statusBadgeEl.textContent = "Unlocked";
    statusBadgeEl.classList.add("unlocked");
    headlineEl.textContent = "Instagram Is Currently Unlocked";
    subtextEl.textContent =
      "Your weekly budget is available (or has reset for the new week). You can return to Instagram.";
  } else {
    statusBadgeEl.textContent = "Blocked";
    statusBadgeEl.classList.remove("unlocked");
    headlineEl.textContent = "Weekly Instagram Budget Used Up";
    subtextEl.textContent =
      "You have used your weekly allowance for Instagram. It will automatically unlock on Monday at 00:00 local time.";
  }

  // Toggle idle vs. active challenge session UI
  const hasActiveChallenge =
    state.challengeStatus === "active" &&
    typeof state.challengeStartTimestamp === "string" &&
    state.challengeStartTimestamp.length > 0;

  challengeIdleView.hidden = hasActiveChallenge;
  challengeActiveView.hidden = !hasActiveChallenge;

  if (hasActiveChallenge) {
    challengeStartDisplayEl.textContent = `Started: ${formatLocalTimestamp(state.challengeStartTimestamp)}`;
    challengeStartDisplayEl.title = `UTC: ${state.challengeStartTimestamp}`;
  }
}

async function handleStartChallenge() {
  startChallengeBtn.disabled = true;
  try {
    // Re-read latest persisted state to prevent accidental overwrite on double-click
    const state = await getState();
    if (
      state.challengeStatus === "active" &&
      typeof state.challengeStartTimestamp === "string" &&
      state.challengeStartTimestamp.length > 0
    ) {
      await renderState();
      return;
    }

    const startIso = new Date().toISOString();
    await setState({
      challengeStatus: "active",
      challengeStartTimestamp: startIso,
    });

    verifyFeedbackEl.hidden = true;
    await renderState();

    // Open Deep-ML in a new tab so the user can begin solving right away
    await chrome.tabs.create({ url: CONFIG.CHALLENGE_PLATFORMS.deepMl });
  } finally {
    startChallengeBtn.disabled = false;
  }
}

async function handleRestartChallenge() {
  const state = await getState();
  if (state.challengeStartTimestamp) {
    const elapsedMs = Date.now() - Date.parse(state.challengeStartTimestamp);
    if (!Number.isNaN(elapsedMs) && elapsedMs < RESTART_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESTART_COOLDOWN_MS - elapsedMs) / 1000);
      showFeedback(
        `Please wait ${waitSec}s before restarting the challenge timestamp.`
      );
      return;
    }
  }

  const confirmed = window.confirm(
    "Restart the challenge timestamp to now?\n\nCommits pushed before the new timestamp will NOT count toward this unlock."
  );
  if (!confirmed) return;

  await setState({
    challengeStatus: "active",
    challengeStartTimestamp: new Date().toISOString(),
  });
  showFeedback("Challenge timestamp restarted to now.");
  await renderState();
}

async function handleVerifyChallenge() {
  const state = await getState();
  if (
    state.challengeStatus !== "active" ||
    !state.challengeStartTimestamp
  ) {
    showFeedback("Start a challenge first before verifying commits.", "error");
    return;
  }

  verifyChallengeBtn.disabled = true;
  const originalLabel = verifyChallengeBtn.textContent;
  verifyChallengeBtn.textContent = "Checking GitHub commits...";
  showFeedback("Fetching commits from configured GitHub repository/repositories...");

  try {
    const result = await verifyChallengeCommits(
      state.challengeStartTimestamp,
      state.redeemedCommitShas
    );

    if (result.ok && result.validCommits.length >= result.requiredCount) {
      // Re-read state to avoid double-redemption race across multiple open tabs
      const latest = await getState();
      if (latest.challengeStatus === "active" && !latest.bonusActive) {
        const commitsToRedeem = result.validCommits.slice(
          0,
          CONFIG.UNLOCK_COMMIT_COUNT
        );
        const updatedRedeemed = Array.from(
          new Set([
            ...(latest.redeemedCommitShas || []),
            ...commitsToRedeem.map((c) => c.sha),
          ])
        );

        await setState({
          redeemedCommitShas: updatedRedeemed,
          bonusActive: true,
          bonusRemainingSeconds: CONFIG.BONUS_UNLOCK_SECONDS,
          challengeStatus: "none",
          challengeStartTimestamp: null,
          lastTickTimestamp: null,
        });

        // Immediately remove the declarativeNetRequest redirect rule
        await chrome.runtime.sendMessage({ type: "SYNC_NOW" }).catch(() => {});
      }
    }

    renderVerificationResult(result);
    await renderState();
  } finally {
    verifyChallengeBtn.disabled = false;
    verifyChallengeBtn.textContent = originalLabel;
  }
}

function updateCountdown() {
  const now = new Date();
  const nextReset = getNextMondayMidnight(now);
  resetCountdownEl.textContent = formatCountdown(
    nextReset.getTime() - now.getTime()
  );
}

startChallengeBtn.addEventListener("click", handleStartChallenge);
verifyChallengeBtn.addEventListener("click", handleVerifyChallenge);
restartChallengeBtn.addEventListener("click", handleRestartChallenge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.weeklyUsedSeconds ||
      changes.bonusActive ||
      changes.bonusRemainingSeconds ||
      changes.weekStartKey ||
      changes.challengeStatus ||
      changes.challengeStartTimestamp)
  ) {
    renderState();
  }
});

renderState();
updateCountdown();
setInterval(updateCountdown, 1000);
