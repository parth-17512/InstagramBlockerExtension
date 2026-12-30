/**
 * Helper wrapper around chrome.storage.local for persistent MV3 state.
 */

/**
 * Returns the local Monday 00:00 date key (YYYY-MM-DD) for the given Date.
 * Used to detect weekly resets at Monday 00:00 local time.
 * @param {Date} [date]
 * @returns {string}
 */
export function getWeekStartKey(date = new Date()) {
  const localMidnight = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const day = localMidnight.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const diffToMonday = day === 0 ? -6 : 1 - day;
  localMidnight.setDate(localMidnight.getDate() + diffToMonday);

  const year = localMidnight.getFullYear();
  const month = String(localMidnight.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(localMidnight.getDate()).padStart(2, "0");
  return `${year}-${month}-${dayOfMonth}`;
}

/**
 * Default persisted state schema.
 */
export const DEFAULT_STATE = {
  weekStartKey: getWeekStartKey(),
  weeklyUsedSeconds: 0,
  lastTickTimestamp: null,
  bonusActive: false,
  bonusRemainingSeconds: 0,
  challengeStatus: "none", // "none" | "active"
  challengeStartTimestamp: null,
  redeemedCommitShas: [],
};

/**
 * Reads the full extension state from chrome.storage.local with defaults applied.
 * @returns {Promise<typeof DEFAULT_STATE>}
 */
export async function getState() {
  const defaults = {
    ...DEFAULT_STATE,
    weekStartKey: getWeekStartKey(),
  };
  return chrome.storage.local.get(defaults);
}

/**
 * Merges partial state updates into chrome.storage.local.
 * @param {Partial<typeof DEFAULT_STATE>} updates
 * @returns {Promise<void>}
 */
export async function setState(updates) {
  await chrome.storage.local.set(updates);
}
