import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const github = require("../github.js");
const model = require("../model.js");

function sha(text) {
  return crypto.createHash("sha1").update(text).digest("hex");
}

function wrap(b64) {
  return b64.replace(/(.{60})/g, "$1\n");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function startMock() {
  const repos = new Set(["finnmcsherry21/hardware-tracker"]);
  const files = new Map();
  const calls = [];
  let sabotageNextGet = false;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const auth = req.headers.authorization || "";
    calls.push({ method: req.method, path: url.pathname, auth });
    const send = (status, payload) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (!auth.startsWith("Bearer ") || auth === "Bearer bad") {
      send(401, { message: "Bad credentials" });
      return;
    }
    if (auth === "Bearer limited") {
      send(403, { message: "Resource not accessible by integration" });
      return;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "repos" || parts.length < 3) {
      send(404, { message: "Not Found" });
      return;
    }
    const owner = decodeURIComponent(parts[1]);
    const repo = decodeURIComponent(parts[2]);
    const repoName = owner + "/" + repo;
    if (!repos.has(repoName)) {
      send(404, { message: "Not Found" });
      return;
    }
    if (parts.length === 3 && req.method === "GET") {
      send(200, { name: repo });
      return;
    }
    if (parts[3] !== "contents") {
      send(404, { message: "Not Found" });
      return;
    }
    const filePath = parts.slice(4).map(decodeURIComponent).join("/");
    const branch = url.searchParams.get("ref") || "main";
    const key = [owner, repo, branch, filePath].join("|");

    if (req.method === "GET") {
      const file = files.get(key);
      if (!file) {
        send(404, { message: "Not Found" });
        return;
      }
      const body = { sha: file.sha, encoding: "base64", content: wrap(github.encodeBase64(file.text)) };
      if (sabotageNextGet) {
        sabotageNextGet = false;
        const changed = file.text + "\n";
        files.set(key, { text: changed, sha: sha(changed) });
      }
      send(200, body);
      return;
    }

    if (req.method === "PUT") {
      const payload = JSON.parse(await readBody(req));
      const text = github.decodeBase64(payload.content);
      const existing = files.get(key);
      if (existing && payload.sha !== existing.sha) {
        send(409, { message: "sha mismatch" });
        return;
      }
      if (!existing && payload.sha) {
        send(409, { message: "sha mismatch" });
        return;
      }
      const next = { text, sha: sha(text) };
      files.set(key, next);
      send(existing ? 200 : 201, { content: { sha: next.sha } });
      return;
    }

    send(404, { message: "Not Found" });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    apiBase: "http://127.0.0.1:" + port,
    files,
    calls,
    sabotage() {
      sabotageNextGet = true;
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

test("base64 round-trips utf-8, including wrapped lines", () => {
  const text = model.serialize(model.SEED) + "µ — ohm\n";
  const decoded = github.decodeBase64(wrap(github.encodeBase64(text)));
  assert.equal(decoded, text);
});

test("save round-trips inventory.json through the contents API", async () => {
  const mock = await startMock();
  const target = {
    apiBase: mock.apiBase,
    owner: "finnmcsherry21",
    repo: "hardware-tracker",
    branch: "main",
    path: "inventory.json",
    token: "github_pat_test_token_value",
  };
  try {
    await github.fetchRepo(target);
    const created = model.serialize(model.SEED);
    const first = await github.saveInventoryFile({ ...target, content: created });
    assert.equal(first.created, true);
    assert.equal(first.unchanged, false);
    const loaded = await github.fetchInventoryFile(target);
    assert.equal(loaded.text, created);

    const editedItems = model.parseInventory(loaded.text);
    editedItems[0].quantity = 3;
    editedItems[0].comment = "bench, with headers";
    const edited = model.serialize(editedItems);
    const second = await github.saveInventoryFile({ ...target, content: edited });
    assert.equal(second.unchanged, false);
    const again = await github.fetchInventoryFile(target);
    assert.equal(again.text, edited);
    assert.equal(again.text.includes('"quantity": 3'), true);
    assert.equal(again.text.includes("bench, with headers"), true);

    const putsBefore = mock.calls.filter((call) => call.method === "PUT").length;
    const third = await github.saveInventoryFile({ ...target, content: edited });
    assert.equal(third.unchanged, true);
    const putsAfter = mock.calls.filter((call) => call.method === "PUT").length;
    assert.equal(putsAfter, putsBefore);

    const put = mock.calls.filter((call) => call.method === "PUT");
    assert.ok(put.length >= 1);
    assert.ok(mock.calls.every((call) => call.auth.startsWith("Bearer github_pat_test_token_value")));
  } finally {
    await mock.close();
  }
});

test("a stale sha is retried once and the latest text is kept", async () => {
  const mock = await startMock();
  const target = {
    apiBase: mock.apiBase,
    owner: "finnmcsherry21",
    repo: "hardware-tracker",
    branch: "main",
    path: "inventory.json",
    token: "github_pat_test_token_value",
  };
  try {
    await github.saveInventoryFile({ ...target, content: "[]\n" });
    mock.sabotage();
    const saved = await github.saveInventoryFile({ ...target, content: model.serialize(model.SEED) });
    assert.equal(saved.unchanged, false);
    const loaded = await github.fetchInventoryFile(target);
    assert.equal(loaded.text, model.serialize(model.SEED));
  } finally {
    await mock.close();
  }
});

test("a known sha saves with one PUT, and a stale one recovers", async () => {
  const mock = await startMock();
  const target = {
    apiBase: mock.apiBase,
    owner: "finnmcsherry21",
    repo: "hardware-tracker",
    branch: "main",
    path: "inventory.json",
    token: "github_pat_test_token_value",
  };
  try {
    const first = await github.saveInventoryFile({ ...target, content: "[]\n" });
    const before = mock.calls.length;
    const second = await github.saveInventoryFile({ ...target, content: model.serialize(model.SEED), sha: first.sha });
    const used = mock.calls.slice(before).map((call) => call.method);
    assert.deepEqual(used, ["PUT"]);
    assert.equal((await github.fetchInventoryFile(target)).text, model.serialize(model.SEED));

    // Someone else committed since: the remembered sha is stale.
    const stale = second.sha;
    await github.saveInventoryFile({ ...target, content: "[]\n", sha: second.sha });
    const third = await github.saveInventoryFile({ ...target, content: model.serialize(model.SEED), sha: stale });
    assert.equal(third.unchanged, false);
    assert.equal((await github.fetchInventoryFile(target)).text, model.serialize(model.SEED));
  } finally {
    await mock.close();
  }
});

test("keepalive is only used when the save fits under the browser limit", async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ method: init.method || "GET", keepalive: !!init.keepalive, size: init.body ? init.body.length : 0 });
    if ((init.method || "GET") === "PUT") {
      return new Response(JSON.stringify({ content: { sha: "next" } }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  const target = { owner: "o", repo: "r", branch: "main", path: "inventory.json", token: "github_pat_x", fetchImpl, sha: "abc" };
  await github.saveInventoryFile({ ...target, content: "[]\n", keepalive: true });
  const bigItems = Array.from({ length: 400 }, (_, i) => ({ name: "Part " + i, quantity: 1, comment: "x".repeat(120) }));
  const big = model.serialize(model.normalize(bigItems));
  await github.saveInventoryFile({ ...target, content: big, keepalive: true });
  const puts = seen.filter((call) => call.method === "PUT");
  assert.equal(puts.length, 2);
  assert.equal(puts[0].keepalive, true);
  assert.ok(puts[1].size > github.KEEPALIVE_LIMIT);
  assert.equal(puts[1].keepalive, false);
});

test("auth and permission errors use plain language", async () => {
  const mock = await startMock();
  const base = {
    apiBase: mock.apiBase,
    owner: "finnmcsherry21",
    repo: "hardware-tracker",
    branch: "main",
    path: "inventory.json",
  };
  try {
    await assert.rejects(github.fetchRepo({ ...base, token: "bad" }), (err) => {
      assert.equal(err.status, 401);
      assert.match(err.message, /didn't accept that token/);
      return true;
    });
    await assert.rejects(github.fetchInventoryFile({ ...base, token: "limited" }), (err) => {
      assert.equal(err.status, 403);
      assert.match(err.message, /Contents/);
      return true;
    });
    await assert.rejects(
      github.fetchRepo({ ...base, token: "github_pat_test_token_value", repo: "missing" }),
      (err) => {
        assert.equal(err.status, 404);
        assert.match(err.message, /Couldn't find that repository/);
        return true;
      }
    );
  } finally {
    await mock.close();
  }
});
