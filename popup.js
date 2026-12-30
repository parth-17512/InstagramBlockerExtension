import { CONFIG } from "./config.js";
import { getState } from "./storage.js";

const statusPillEl = document.getElementById("status-pill");
const statLabelEl = document.getElementById("stat-label");
const statValueEl = document.getElementById("stat-value");
const statSubEl = document.getElementById("stat-sub");
const progressFillEl = document.getElementById("progress-fill");
const challengeCardEl = document.getElementById("challenge-card");
const challengeDetailEl = document.getElementById("challenge-detail");
const redeemedCountEl = document.getElementById("redeemed-count");

let cachedState = null;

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
 * Computes next Monday 00:00 local time Date.
 * @param {Date} [now]
 * @returns {Date}
 */
function getNextMondayMidnight(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = next.getDay();
  const daysUntilNextMonday = day === 0 ? 1 : 8 - day;
  next.setDate(next.getDate() + daysUntilNextMonday);
  return next;
}

/**
 * Formats milliseconds as "Xd Xh Xm".
 * @param {number} ms
 * @returns {string}
 */
function formatShortCountdown(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return `${days}d ${hours}h ${minutes}m`;
}

/**
 * Formats a UTC ISO-8601 timestamp into a concise local time string.
 * @param {string} isoString
 * @returns {string}
 */
function formatLocalTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function render(state) {
  if (!state) return;

  const now = Date.now();
  const liveDelta =
    typeof state.lastTickTimestamp === "number"
      ? Math.max(0, (now - state.lastTickTimestamp) / 1000)
      : 0;

  const effectiveBonusRemaining = state.bonusActive
    ? Math.max(0, state.bonusRemainingSeconds - liveDelta)
    : 0;
  const effectiveWeeklyUsed = state.bonusActive
    ? state.weeklyUsedSeconds
    : state.weeklyUsedSeconds + liveDelta;

  const isBonusActive = state.bonusActive && effectiveBonusRemaining > 0;
  const isBlocked =
    !isBonusActive && effectiveWeeklyUsed >= CONFIG.WEEKLY_LIMIT_SECONDS;

  statusPillEl.className = "pill";
  statValueEl.className = "stat-value";
  progressFillEl.className = "progress-fill";

  if (isBonusActive) {
    const pct = Math.min(
      100,
      (effectiveBonusRemaining / CONFIG.BONUS_UNLOCK_SECONDS) * 100
    );
    statusPillEl.textContent = "Bonus";
    statusPillEl.classList.add("bonus");
    statLabelEl.textContent = "Bonus Remaining";
    statValueEl.textContent = formatMMSS(effectiveBonusRemaining);
    statValueEl.classList.add("bonus");
    statSubEl.textContent = `of ${formatMMSS(CONFIG.BONUS_UNLOCK_SECONDS)} bonus unlock`;
    progressFillEl.style.width = `${pct}%`;
    progressFillEl.classList.add("bonus");
  } else if (isBlocked) {
    const nextReset = getNextMondayMidnight(new Date(now));
    statusPillEl.textContent = "Blocked";
    statusPillEl.classList.add("blocked");
    statLabelEl.textContent = "Status";
    statValueEl.textContent = "Blocked";
    statValueEl.classList.add("blocked");
    statSubEl.textContent = `Resets in ${formatShortCountdown(nextReset.getTime() - now)}`;
    progressFillEl.style.width = "0%";
    progressFillEl.classList.add("blocked");
  } else {
    const remaining = Math.max(
      0,
      CONFIG.WEEKLY_LIMIT_SECONDS - effectiveWeeklyUsed
    );
    const pct = Math.min(100, (remaining / CONFIG.WEEKLY_LIMIT_SECONDS) * 100);
    statusPillEl.textContent = "Active";
    statLabelEl.textContent = "Weekly Remaining";
    statValueEl.textContent = formatMMSS(remaining);
    statSubEl.textContent = `of ${formatMMSS(CONFIG.WEEKLY_LIMIT_SECONDS)} weekly budget`;
    progressFillEl.style.width = `${pct}%`;
  }

  const hasChallenge =
    state.challengeStatus === "active" &&
    typeof state.challengeStartTimestamp === "string" &&
    state.challengeStartTimestamp.length > 0;

  challengeCardEl.hidden = !hasChallenge;
  if (hasChallenge) {
    challengeDetailEl.textContent = `Started ${formatLocalTime(state.challengeStartTimestamp)} • Goal: ${CONFIG.UNLOCK_COMMIT_COUNT} commits`;
  }

  const redeemedTotal = Array.isArray(state.redeemedCommitShas)
    ? state.redeemedCommitShas.length
    : 0;
  redeemedCountEl.textContent = `Redeemed commits: ${redeemedTotal}`;
}

async function refresh() {
  cachedState = await getState();
  render(cachedState);
}

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") {
    refresh();
  }
});

refresh();
setInterval(() => render(cachedState), 1000);
