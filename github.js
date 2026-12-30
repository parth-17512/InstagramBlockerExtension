import { CONFIG } from "./config.js";

/**
 * Builds request headers for the GitHub REST API.
 * Only attaches Authorization when a token is configured in config.js.
 * @returns {Record<string, string>}
 */
function buildHeaders() {
  const headers = {
    Accept: "application/vnd.github+json",
  };
  const token = (CONFIG.GITHUB.token || "").trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Formats a clear rate-limit error message using GitHub response headers.
 * @param {Response} response
 * @returns {string}
 */
function formatRateLimitMessage(response) {
  const resetHeader = response.headers.get("x-ratelimit-reset");
  const retryAfter = response.headers.get("retry-after");

  if (resetHeader) {
    const resetMs = Number(resetHeader) * 1000;
    if (!Number.isNaN(resetMs) && resetMs > 0) {
      const timeStr = new Date(resetMs).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      return `GitHub API rate limit reached (HTTP ${response.status}). Resets at ${timeStr}. Instagram remains blocked.`;
    }
  }

  if (retryAfter) {
    return `GitHub API rate limit reached (HTTP ${response.status}). Retry after ${retryAfter}s. Instagram remains blocked.`;
  }

  return `GitHub API rate limit reached (HTTP ${response.status}). Instagram remains blocked.`;
}

/**
 * Performs a GitHub GET request and throws descriptive fail-closed errors.
 * @param {string} url
 * @param {Record<string, string>} headers
 * @returns {Promise<any>}
 */
async function githubGetJson(url, headers) {
  let response;
  try {
    response = await fetch(url, { headers });
  } catch {
    throw new Error(
      "Network error while contacting GitHub API (offline or unreachable). Instagram remains blocked."
    );
  }

  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 429 || remaining === "0") {
      throw new Error(formatRateLimitMessage(response));
    }
    throw new Error(
      `GitHub API access denied (HTTP 403). Check repository visibility or add a read-only token in config.js.`
    );
  }

  if (response.status === 404) {
    throw new Error(
      `GitHub repository not found or private without a token (HTTP 404). Check config.js.`
    );
  }

  if (!response.ok) {
    throw new Error(
      `GitHub API error (HTTP ${response.status}). Instagram remains blocked.`
    );
  }

  return response.json();
}

/**
 * Normalizes a commit message for duplicate detection within a challenge session.
 * @param {string} message
 * @returns {string}
 */
function normalizeMessage(message) {
  return (message || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Shortens a commit message to its first line for compact UI display.
 * @param {string} message
 * @returns {string}
 */
function firstLine(message) {
  return (message || "").split(/\r?\n/)[0].trim() || "(no message)";
}

/**
 * Returns true if a file path matches at least one configured allowed path prefix.
 * @param {string} filename
 * @param {string[]} allowedPaths
 * @returns {boolean}
 */
function matchesAllowedPaths(filename, allowedPaths) {
  return allowedPaths.some((prefix) => {
    const clean = prefix.replace(/^\/+/, "");
    return clean.length > 0 && filename.startsWith(clean);
  });
}

/**
 * Fetches and validates candidate commits across all configured repositories
 * since challengeStartTimestamp, applying anti-cheat rules.
 *
 * Fail-closed: returns `{ ok: false, error }` on any network, config, or API error.
 *
 * @param {string} challengeStartTimestamp - UTC ISO-8601 timestamp
 * @param {string[]} redeemedCommitShas - Already-redeemed commit SHAs
 */
export async function verifyChallengeCommits(
  challengeStartTimestamp,
  redeemedCommitShas = []
) {
  const startMs = Date.parse(challengeStartTimestamp);
  if (!challengeStartTimestamp || Number.isNaN(startMs)) {
    return {
      ok: false,
      error: "Invalid challenge start timestamp. Instagram remains blocked.",
    };
  }

  const owner = (CONFIG.GITHUB.owner || "").trim();
  const configuredRepos = (CONFIG.GITHUB.repos || []).filter(
    (repo) =>
      repo &&
      typeof repo.name === "string" &&
      repo.name.trim().length > 0 &&
      !repo.name.startsWith("YOUR_")
  );

  if (!owner || configuredRepos.length === 0) {
    return {
      ok: false,
      error:
        "No GitHub repositories configured yet. Set your repo name(s) in config.js and reload the extension.",
    };
  }

  const headers = buildHeaders();
  const redeemedSet = new Set(redeemedCommitShas);
  const seenShas = new Set();
  const seenMessages = new Set();

  const validCommits = [];
  const rejectedCommits = [];
  const breakdown = {
    "deep-ml": 0,
    "deep-agnt": 0,
  };

  try {
    // 1. Collect candidate commits from every configured repository
    const candidates = [];

    for (const repo of configuredRepos) {
      const repoName = repo.name.trim();
      const url = new URL(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits`
      );
      url.searchParams.set("since", challengeStartTimestamp);
      url.searchParams.set("per_page", "100");
      if (repo.branch && repo.branch.trim()) {
        url.searchParams.set("sha", repo.branch.trim());
      }

      const commits = await githubGetJson(url.toString(), headers);
      if (!Array.isArray(commits)) continue;

      for (const item of commits) {
        if (!item || !item.sha || seenShas.has(item.sha)) continue;
        seenShas.add(item.sha);
        candidates.push({ item, repo, repoName });
      }
    }

    // 2. Apply anti-cheat filtering to each unique commit
    const minAdditions = Math.max(1, Number(CONFIG.MIN_COMMIT_ADDITIONS) || 1);
    const requiredCount = Math.max(1, Number(CONFIG.UNLOCK_COMMIT_COUNT) || 5);

    for (const { item, repo, repoName } of candidates) {
      // Stop fetching commit details once we already have enough valid commits
      if (validCommits.length >= requiredCount) {
        break;
      }

      const sha = item.sha;
      const rawMessage = item.commit?.message || "";
      const summary = firstLine(rawMessage);
      const source = repo.source === "deep-agnt" ? "deep-agnt" : "deep-ml";
      const commitDateStr =
        item.commit?.committer?.date || item.commit?.author?.date || "";
      const commitMs = Date.parse(commitDateStr);

      if (redeemedSet.has(sha)) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason: "already redeemed",
        });
        continue;
      }

      if (Number.isNaN(commitMs) || commitMs <= startMs) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason: "before challenge start",
        });
        continue;
      }

      const normalized = normalizeMessage(rawMessage);
      if (!normalized) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason: "empty message",
        });
        continue;
      }

      if (seenMessages.has(normalized)) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason: "duplicate message",
        });
        continue;
      }

      // 3. Fetch commit detail to reject empty/trivial or out-of-path commits
      const detailUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits/${encodeURIComponent(sha)}`;
      const detail = await githubGetJson(detailUrl, headers);

      const files = Array.isArray(detail.files) ? detail.files : [];
      if (files.length === 0) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason: "empty diff",
        });
        continue;
      }

      const allowedPaths = Array.isArray(repo.allowedPaths)
        ? repo.allowedPaths.filter((p) => typeof p === "string" && p.trim())
        : [];

      let countedAdditions = 0;
      if (allowedPaths.length > 0) {
        const matchingFiles = files.filter((file) =>
          matchesAllowedPaths(file.filename || "", allowedPaths)
        );
        if (matchingFiles.length === 0) {
          rejectedCommits.push({
            sha,
            message: summary,
            source,
            repoName,
            reason: "outside allowed paths",
          });
          continue;
        }
        countedAdditions = matchingFiles.reduce(
          (sum, file) => sum + (Number(file.additions) || 0),
          0
        );
      } else {
        countedAdditions = Number(detail.stats?.additions) || 0;
      }

      if (countedAdditions < minAdditions) {
        rejectedCommits.push({
          sha,
          message: summary,
          source,
          repoName,
          reason:
            countedAdditions === 0
              ? "empty diff"
              : `trivial diff (< ${minAdditions} lines)`,
        });
        continue;
      }

      // Commit passed all checks
      seenMessages.add(normalized);
      validCommits.push({
        sha,
        message: summary,
        source,
        repoName,
        date: commitDateStr,
        additions: countedAdditions,
      });
      breakdown[source] = (breakdown[source] || 0) + 1;
    }

    return {
      ok: true,
      requiredCount: CONFIG.UNLOCK_COMMIT_COUNT,
      validCommits,
      rejectedCommits,
      breakdown,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Unexpected error verifying GitHub commits. Instagram remains blocked.",
    };
  }
}
