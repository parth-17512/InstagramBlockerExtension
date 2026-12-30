/**
 * Copy this file to `config.js` and fill in your own GitHub username,
 * repository names, and optional fine-grained read-only token.
 *
 * `config.js` is gitignored so your token is never committed.
 */
export const CONFIG = {
  // Target domain (matches instagram.com and all subdomains)
  TARGET_DOMAIN: "instagram.com",

  // Weekly budget: 30 minutes (1800 seconds), resets Monday 00:00 local time
  WEEKLY_LIMIT_SECONDS: 30 * 60,

  // Challenge platforms
  CHALLENGE_PLATFORMS: {
    deepMl: "https://www.deep-ml.com",
    deepAgnt: "https://deep-agnt.com/problems",
  },

  // Unlock rules
  UNLOCK_COMMIT_COUNT: 5,
  BONUS_UNLOCK_SECONDS: 5 * 60,
  MIN_COMMIT_ADDITIONS: 1,

  // Tracking & MV3 service worker wakeup settings
  IDLE_DETECTION_SECONDS: 60,
  ALARM_NAME: "instagram-tracker-tick",
  TICK_PERIOD_MINUTES: 0.5,

  // GitHub verification configuration
  GITHUB: {
    owner: "YOUR_GITHUB_USERNAME",
    repos: [
      {
        name: "YOUR_DEEP_ML_REPO",
        source: "deep-ml",
        branch: "main",
        allowedPaths: [],
      },
      {
        name: "YOUR_DEEP_AGNT_REPO",
        source: "deep-agnt",
        branch: "main",
        allowedPaths: [],
      },
    ],
    // Optional fine-grained read-only PAT for private repos or higher rate limits
    token: "",
  },
};
