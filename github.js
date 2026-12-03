// Read and write inventory.json through the GitHub Contents API.
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HardwareGitHub = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  var API_BASE = "https://api.github.com";
  // Browsers refuse keepalive requests whose bodies add up to more than 64 KiB.
  // Stay under that, and send bigger saves as normal requests instead.
  var KEEPALIVE_LIMIT = 60000;

  function GitHubError(message, status) {
    var err = new Error(message);
    err.name = "GitHubError";
    err.status = status;
    return err;
  }

  function encodeBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function decodeBase64(value) {
    var binary = atob(String(value).replace(/\s/g, ""));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function explainGitHubError(status, body, notFoundMessage) {
    var message = body && typeof body.message === "string" ? body.message : "";
    if (status === 401) return "GitHub didn't accept that token. Paste the whole token and try again.";
    if (status === 403 && /rate limit/i.test(message)) {
      return "GitHub is rate limiting this browser. Wait a minute and try again.";
    }
    if (status === 403) {
      return "That token can't edit files in this repo. Set Contents to Read and write, then try again.";
    }
    if (status === 404) {
      return notFoundMessage || "Couldn't find that repository or inventory.json.";
    }
    if (status === 409) return "The file changed while saving. Try again.";
    if (status === 422) return "GitHub refused the update. Reload the page and try again.";
    if (message) return "GitHub error (" + status + "): " + message;
    return "GitHub error (" + status + ").";
  }

  function buildHeaders(token, json) {
    var headers = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (json) headers["Content-Type"] = "application/json";
    var inNode =
      typeof process !== "undefined" &&
      process.versions &&
      process.versions.node &&
      typeof document === "undefined";
    if (inNode) headers["User-Agent"] = "hardware-tracker";
    return headers;
  }

  function resolveFetch(fetchImpl) {
    return fetchImpl || fetch;
  }

  function repoUrl(options) {
    var base = options.apiBase || API_BASE;
    return base + "/repos/" + encodeURIComponent(options.owner) + "/" + encodeURIComponent(options.repo);
  }

  function contentsUrl(options) {
    var path = String(options.path || "inventory.json")
      .split("/")
      .map(function (part) {
        return encodeURIComponent(part);
      })
      .join("/");
    return repoUrl(options) + "/contents/" + path;
  }

  function assertTarget(options) {
    if (!options.owner || !options.repo) {
      throw GitHubError("Add the GitHub username and repository name in Set up saving.", 0);
    }
    if (!options.token) {
      throw GitHubError("Paste a token first.", 0);
    }
  }

  async function readError(res, notFoundMessage) {
    var body = {};
    try {
      body = await res.json();
    } catch (err) {
      body = {};
    }
    throw GitHubError(explainGitHubError(res.status, body, notFoundMessage), res.status);
  }

  async function fetchRepo(options) {
    assertTarget(options);
    var doFetch = resolveFetch(options.fetchImpl);
    var res = await doFetch(repoUrl(options), {
      method: "GET",
      headers: buildHeaders(options.token, false),
      cache: "no-store",
    });
    if (res.status === 404) {
      throw GitHubError(
        "Couldn't find that repository. Check the username and repository name. If the repo is private, the token needs access to it.",
        404
      );
    }
    if (!res.ok) await readError(res);
    return true;
  }

  async function fetchInventoryFile(options) {
    assertTarget(options);
    var doFetch = resolveFetch(options.fetchImpl);
    var url = new URL(contentsUrl(options));
    url.searchParams.set("ref", options.branch || "main");
    var res = await doFetch(url.toString(), {
      method: "GET",
      headers: buildHeaders(options.token, false),
      cache: "no-store",
      keepalive: !!options.keepalive,
    });
    if (res.status === 404) {
      throw GitHubError("Couldn't find inventory.json on that branch.", 404);
    }
    if (!res.ok) await readError(res, "Couldn't find inventory.json on that branch.");
    var payload = await res.json();
    if (!payload || typeof payload.content !== "string" || !payload.sha) {
      throw GitHubError("GitHub sent a response this page couldn't read.", res.status);
    }
    return {
      sha: payload.sha,
      text: decodeBase64(payload.content).replace(/\r\n/g, "\n"),
    };
  }

  async function putContents(options, sha) {
    var doFetch = resolveFetch(options.fetchImpl);
    var body = {
      message: options.message || "Update inventory",
      content: encodeBase64(options.content),
      branch: options.branch || "main",
    };
    if (sha) body.sha = sha;
    var json = JSON.stringify(body);
    var keepalive = !!options.keepalive && json.length <= KEEPALIVE_LIMIT;
    var init = {
      method: "PUT",
      headers: buildHeaders(options.token, true),
      body: json,
      keepalive: keepalive,
    };
    if (!keepalive && typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
      init.signal = AbortSignal.timeout(20000);
    }
    return doFetch(contentsUrl(options), init);
  }

  async function saveInventoryFile(options) {
    assertTarget(options);
    if (typeof options.content !== "string") {
      throw GitHubError("Nothing to save.", 0);
    }
    async function latestOrNull() {
      try {
        return await fetchInventoryFile(options);
      } catch (err) {
        if (!err || err.status !== 404) throw err;
        return null;
      }
    }

    async function once(sha, allowRetry) {
      var res = await putContents(options, sha);
      // 409: the sha is out of date. 422: GitHub wanted a sha (or a different one).
      if ((res.status === 409 || res.status === 422) && allowRetry) {
        var latest = await latestOrNull();
        if (latest && latest.text === options.content) {
          return { sha: latest.sha, unchanged: true, created: false };
        }
        return once(latest ? latest.sha : null, false);
      }
      if (res.status !== 200 && res.status !== 201) {
        await readError(res, "Couldn't find inventory.json on that branch.");
      }
      var payload = await res.json();
      var nextSha = payload && payload.content ? payload.content.sha : null;
      return { sha: nextSha, unchanged: false, created: res.status === 201 };
    }

    // With the sha from the last load or save, this is a single PUT, which matters when the tab is closing.
    if (options.sha) return once(options.sha, true);

    var existing = await latestOrNull();
    if (existing && existing.text === options.content) {
      return { sha: existing.sha, unchanged: true, created: false };
    }
    return once(existing ? existing.sha : null, true);
  }

  return {
    GitHubError: GitHubError,
    KEEPALIVE_LIMIT: KEEPALIVE_LIMIT,
    encodeBase64: encodeBase64,
    decodeBase64: decodeBase64,
    explainGitHubError: explainGitHubError,
    fetchRepo: fetchRepo,
    fetchInventoryFile: fetchInventoryFile,
    saveInventoryFile: saveInventoryFile,
  };
});
