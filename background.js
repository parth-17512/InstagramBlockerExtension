import { CONFIG } from "./config.js";
import { getState, getWeekStartKey, setState } from "./storage.js";

const BLOCK_RULE_ID = 1;
const LIMIT_ALARM_NAME = "instagram-limit-reached";

/**
 * Serializes state transitions so concurrent Chrome events
 * cannot race on chrome.storage.local read-modify-write.
 */
let syncQueue = Promise.resolve();

/**
 * Returns true if the URL belongs to instagram.com or any of its subdomains.
 * @param {string | undefined} url
 * @returns {boolean}
 */
function isInstagramUrl(url) {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "http:" && protocol !== "https:") return false;
    return (
      hostname === CONFIG.TARGET_DOMAIN ||
      hostname.endsWith(`.${CONFIG.TARGET_DOMAIN}`)
    );
  } catch {
    return false;
  }
}

/**
 * Returns true when the weekly budget is exhausted and no bonus unlock is active.
 * @param {Awaited<ReturnType<typeof getState>>} state
 * @returns {boolean}
 */
function isBlockedState(state) {
  return (
    state.weeklyUsedSeconds >= CONFIG.WEEKLY_LIMIT_SECONDS && !state.bonusActive
  );
}

/**
 * Checks whether the user is currently actively viewing an Instagram tab:
 * - A Chrome window is focused
 * - The active tab in that window is on instagram.com
 * - The user is not idle or locked
 * @returns {Promise<boolean>}
 */
async function isActivelyViewingInstagram() {
  try {
    const focusedWindow = await chrome.windows.getLastFocused({
      populate: false,
    });
    if (!focusedWindow || !focusedWindow.focused) {
      return false;
    }

    const [activeTab] = await chrome.tabs.query({
      active: true,
      windowId: focusedWindow.id,
    });
    if (!activeTab || !isInstagramUrl(activeTab.url)) {
      return false;
    }

    const idleState = await chrome.idle.queryState(
      CONFIG.IDLE_DETECTION_SECONDS
    );
    return idleState === "active";
  } catch {
    return false;
  }
}

/**
 * Ensures the periodic wakeup alarm and idle detection interval are configured.
 */
async function ensureAlarmsAndIdle() {
  chrome.idle.setDetectionInterval(CONFIG.IDLE_DETECTION_SECONDS);

  const existing = await chrome.alarms.get(CONFIG.ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(CONFIG.ALARM_NAME, {
      periodInMinutes: CONFIG.TICK_PERIOD_MINUTES,
    });
  }
}

/**
 * Enables or disables the declarativeNetRequest redirect rule for instagram.com
 * so fast reloads and new tabs are blocked at the network layer.
 * @param {boolean} shouldBlock
 */
async function syncBlockingRule(shouldBlock) {
  if (shouldBlock) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [BLOCK_RULE_ID],
      addRules: [
        {
          id: BLOCK_RULE_ID,
          priority: 1,
          action: {
            type: "redirect",
            redirect: { extensionPath: "/blocked.html" },
          },
          condition: {
            urlFilter: `||${CONFIG.TARGET_DOMAIN}`,
            resourceTypes: ["main_frame"],
          },
        },
      ],
    });
  } else {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [BLOCK_RULE_ID],
    });
  }
}

/**
 * Redirects any currently open Instagram tabs to blocked.html.
 */
async function redirectOpenInstagramTabs() {
  const blockedUrl = chrome.runtime.getURL("blocked.html");
  const tabs = await chrome.tabs.query({
    url: [
      `*://*.${CONFIG.TARGET_DOMAIN}/*`,
      `*://${CONFIG.TARGET_DOMAIN}/*`,
    ],
  });

  await Promise.all(
    tabs.map((tab) =>
      tab.id
        ? chrome.tabs.update(tab.id, { url: blockedUrl }).catch(() => {})
        : Promise.resolve()
    )
  );
}

/**
 * Schedules or clears a one-shot alarm for the exact moment the weekly budget runs out.
 * @param {boolean} shouldTrack
 * @param {number} remainingSeconds
 */
async function syncLimitAlarm(shouldTrack, remainingSeconds) {
  await chrome.alarms.clear(LIMIT_ALARM_NAME);
  if (shouldTrack && remainingSeconds > 0) {
    chrome.alarms.create(LIMIT_ALARM_NAME, {
      when: Date.now() + remainingSeconds * 1000,
    });
  }
}

/**
 * Checks for Monday 00:00 local weekly reset, updates active time tracking,
 * and enforces hard blocking when the weekly budget is exhausted.
 */
async function runSync() {
  const state = await getState();
  const now = Date.now();
  const currentWeekKey = getWeekStartKey(new Date(now));

  let {
    weekStartKey,
    weeklyUsedSeconds,
    lastTickTimestamp,
    bonusActive,
    bonusRemainingSeconds,
    challengeStatus,
    challengeStartTimestamp,
  } = state;

  // 1. Automatic weekly reset every Monday 00:00 local time
  if (weekStartKey !== currentWeekKey) {
    weekStartKey = currentWeekKey;
    weeklyUsedSeconds = 0;
    lastTickTimestamp = null;
    bonusActive = false;
    bonusRemainingSeconds = 0;
    challengeStatus = "none";
    challengeStartTimestamp = null;
  } else if (typeof lastTickTimestamp === "number") {
    // 2. Persist wall-clock elapsed time once (independent of open Instagram tab count)
    // Cap single-tick delta so waking from laptop sleep/hibernation cannot drain the budget
    const rawElapsed = Math.max(0, (now - lastTickTimestamp) / 1000);
    const maxTickSeconds = CONFIG.IDLE_DETECTION_SECONDS + 15;
    const elapsedSeconds = Math.min(rawElapsed, maxTickSeconds);
    if (bonusActive) {
      bonusRemainingSeconds = Math.max(
        0,
        bonusRemainingSeconds - elapsedSeconds
      );
      if (bonusRemainingSeconds <= 0) {
        bonusActive = false;
        bonusRemainingSeconds = 0;
      }
    } else {
      weeklyUsedSeconds += elapsedSeconds;
    }
  }

  // Guard against a stale active flag with 0 remaining bonus time
  if (bonusActive && bonusRemainingSeconds <= 0) {
    bonusActive = false;
    bonusRemainingSeconds = 0;
  }

  const nextState = {
    ...state,
    weekStartKey,
    weeklyUsedSeconds,
    bonusActive,
    bonusRemainingSeconds,
    challengeStatus,
    challengeStartTimestamp,
  };

  // 3. Enforce hard block if weekly budget is exhausted and no bonus is active
  const blocked = isBlockedState(nextState);
  await syncBlockingRule(blocked);

  if (blocked) {
    lastTickTimestamp = null;
    await setState({
      weekStartKey,
      weeklyUsedSeconds,
      lastTickTimestamp,
      bonusActive,
      bonusRemainingSeconds,
      challengeStatus,
      challengeStartTimestamp,
    });
    await syncLimitAlarm(false, 0);
    await redirectOpenInstagramTabs();
    return;
  }

  // 4. Otherwise, track active Instagram time only when focused + active + non-idle
  const shouldTrack = await isActivelyViewingInstagram();
  lastTickTimestamp = shouldTrack ? now : null;

  await setState({
    weekStartKey,
    weeklyUsedSeconds,
    lastTickTimestamp,
    bonusActive,
    bonusRemainingSeconds,
    challengeStatus,
    challengeStartTimestamp,
  });

  const remainingSeconds = bonusActive
    ? bonusRemainingSeconds
    : Math.max(0, CONFIG.WEEKLY_LIMIT_SECONDS - weeklyUsedSeconds);
  await syncLimitAlarm(shouldTrack, remainingSeconds);
}

function scheduleSync() {
  syncQueue = syncQueue.then(runSync).catch((err) => {
    console.error("[InstagramBlocker] Sync error:", err);
  });
  return syncQueue;
}

// --- Top-level MV3 Event Listeners ---

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === "SYNC_NOW") {
    scheduleSync().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarmsAndIdle().then(scheduleSync);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarmsAndIdle().then(scheduleSync);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CONFIG.ALARM_NAME || alarm.name === LIMIT_ALARM_NAME) {
    scheduleSync();
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  if (isInstagramUrl(tab.pendingUrl || tab.url)) {
    scheduleSync();
  }
});

chrome.tabs.onActivated.addListener(() => {
  scheduleSync();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (
    changeInfo.url ||
    (tab.active && changeInfo.status === "complete") ||
    isInstagramUrl(tab.url)
  ) {
    scheduleSync();
  }
});

chrome.tabs.onRemoved.addListener(() => {
  scheduleSync();
});

chrome.windows.onFocusChanged.addListener(() => {
  scheduleSync();
});

chrome.idle.onStateChanged.addListener(() => {
  scheduleSync();
});
