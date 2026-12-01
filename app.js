// Page behavior. A saved token stays in localStorage and is only sent to api.github.com.
(function () {
  "use strict";

  var model = globalThis.HardwareModel;
  var github = globalThis.HardwareGitHub;

  var TOKEN_KEY = "hardware-tracker.token";
  var REPO_KEY = "hardware-tracker.repo";
  var CACHE_KEY = "hardware-tracker.cache";
  var DEFAULT_REPO = {
    owner: "finnmcsherry21",
    repo: "hardware-tracker",
    branch: "main",
    path: "inventory.json",
  };

  var items = [];
  var dirty = false;
  var savedText = "";
  var mode = "local";
  var statusOverride = "";
  var saving = false;
  var pending = false;
  var saveTimer = 0;
  var hideFlushStarted = false;
  var armed = null;

  var statusEl = document.getElementById("status");
  var noticeEl = document.getElementById("notice");
  var listEl = document.getElementById("list");
  var emptyEl = document.getElementById("empty");
  var noMatchesEl = document.getElementById("no-matches");
  var countEl = document.getElementById("count");
  var searchEl = document.getElementById("search");
  var setupButton = document.getElementById("setup-button");
  var setupDialog = document.getElementById("setup");
  var setupForm = document.getElementById("setup-form");
  var setupResult = document.getElementById("setup-result");
  var tokenInput = document.getElementById("token");
  var showToken = document.getElementById("show-token");
  var ownerInput = document.getElementById("owner");
  var repoInput = document.getElementById("repo");
  var branchInput = document.getElementById("branch");
  var readmeLink = document.getElementById("readme-link");
  var forgetButton = document.getElementById("forget");
  var reloadButton = document.getElementById("reload");
  var saveTokenButton = document.getElementById("save-token");
  var addForm = document.getElementById("add-form");
  var addName = document.getElementById("add-name");
  var addQty = document.getElementById("add-qty");
  var addComment = document.getElementById("add-comment");
  var exportButton = document.getElementById("export");
  var importButton = document.getElementById("import-button");
  var importInput = document.getElementById("import-file");

  if (!model || !github || !statusEl || !listEl) {
    if (noticeEl) {
      noticeEl.hidden = false;
      noticeEl.textContent = "The page scripts didn't load.";
    }
    return;
  }

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      /* private mode */
    }
  }

  function getToken() {
    var token = storageGet(TOKEN_KEY);
    return token ? token.trim() : "";
  }

  function detectedRepo() {
    var match = /^([A-Za-z0-9-]+)\.github\.io$/i.exec(location.hostname);
    if (!match) return null;
    var owner = match[1];
    var parts = location.pathname.split("/").filter(Boolean);
    var first = parts[0] ? decodeURIComponent(parts[0]) : "";
    var repo = !first || first === "index.html" ? owner + ".github.io" : first;
    return { owner: owner, repo: repo, branch: "main", path: "inventory.json" };
  }

  function savedRepo() {
    var raw = storageGet(REPO_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.owner || !parsed.repo) return null;
      return {
        owner: String(parsed.owner).trim(),
        repo: String(parsed.repo).trim(),
        branch: String(parsed.branch || "main").trim() || "main",
        path: "inventory.json",
      };
    } catch (err) {
      return null;
    }
  }

  function effectiveRepo() {
    return savedRepo() || detectedRepo() || DEFAULT_REPO;
  }

  function readCache() {
    var raw = storageGet(CACHE_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      return { items: model.normalize(parsed.items), dirty: !!parsed.dirty };
    } catch (err) {
      return null;
    }
  }

  function writeCache() {
    storageSet(CACHE_KEY, JSON.stringify({ items: items, dirty: dirty }));
  }

  function friendlyError(err) {
    if (err && err.name === "GitHubError" && err.message) return err.message;
    return "Couldn't reach GitHub. Check your connection. Your edits are still on this device.";
  }

  function renderStatus() {
    var text = statusOverride;
    if (!text) {
      if (mode === "saving") text = "Saving…";
      else if (mode === "saved") text = "Saved to GitHub";
      else if (mode === "error") text = "Couldn't save to GitHub.";
      else if (dirty) text = "Not saved to the file yet";
      else if (getToken()) text = "Loaded from GitHub";
      else text = "Not saving to GitHub yet";
    }
    statusEl.textContent = text;
    var state = mode;
    if (mode === "local" && dirty) state = "dirty";
    if (mode === "error") state = "error";
    statusEl.dataset.state = state;
    document.title = dirty && mode !== "saved" ? "● Hardware tracker" : "Hardware tracker";
    var connected = !!getToken();
    setupButton.textContent = connected ? "GitHub settings" : "Set up saving";
    setupButton.classList.toggle("is-connected", connected);
  }

  function setMode(next, message) {
    mode = next;
    statusOverride = message || "";
    renderStatus();
  }

  function setNotice(message) {
    if (!message) {
      noticeEl.hidden = true;
      noticeEl.textContent = "";
      return;
    }
    noticeEl.hidden = false;
    noticeEl.textContent = message;
  }

  function partsLabel(count) {
    return count === 1 ? "1 part" : count + " parts";
  }

  function updateCount() {
    var query = searchEl.value.trim();
    var shown = 0;
    var rows = listEl.querySelectorAll(".item");
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].hidden) shown++;
    }
    if (!query) countEl.textContent = partsLabel(items.length);
    else if (shown === 0) countEl.textContent = "No matches";
    else countEl.textContent = shown + " of " + items.length;
    emptyEl.hidden = items.length !== 0;
    noMatchesEl.hidden = !(query && items.length > 0 && shown === 0);
  }

  function applyFilter() {
    var query = searchEl.value;
    var rows = listEl.querySelectorAll(".item");
    for (var i = 0; i < rows.length; i++) {
      var item = items[Number(rows[i].dataset.index)];
      rows[i].hidden = !(item && model.matches(item, query));
    }
    updateCount();
  }

  function disarm() {
    if (!armed) return;
    armed.classList.remove("is-confirming");
    armed.textContent = "Delete";
    armed = null;
  }

  function arm(button) {
    if (armed && armed !== button) disarm();
    armed = button;
    button.classList.add("is-confirming");
    button.textContent = "Confirm";
  }

  function renderList() {
    disarm();
    listEl.replaceChildren();
    items.forEach(function (item, index) {
      listEl.appendChild(renderItem(item, index));
    });
    applyFilter();
  }

  function renderItem(item, index) {
    var li = document.createElement("li");
    li.className = "item";
    li.dataset.index = String(index);

    var nameInput = document.createElement("input");
    nameInput.className = "name-input";
    nameInput.value = item.name;
    nameInput.maxLength = 120;
    nameInput.autocomplete = "off";
    nameInput.autocapitalize = "off";
    nameInput.spellcheck = false;
    nameInput.setAttribute("aria-label", "Name");
    nameInput.enterKeyHint = "done";

    var commentInput = document.createElement("input");
    commentInput.className = "comment-input";
    commentInput.value = item.comment;
    commentInput.maxLength = 400;
    commentInput.placeholder = "Comment";
    commentInput.autocomplete = "off";
    commentInput.setAttribute("aria-label", "Comment for " + item.name);
    commentInput.enterKeyHint = "done";

    var stepper = document.createElement("div");
    stepper.className = "stepper";

    var minus = document.createElement("button");
    minus.type = "button";
    minus.textContent = "−";
    minus.disabled = item.quantity === 0;
    minus.setAttribute("aria-label", "Decrease quantity of " + item.name);

    var qtyInput = document.createElement("input");
    qtyInput.type = "number";
    qtyInput.inputMode = "numeric";
    qtyInput.min = "0";
    qtyInput.step = "1";
    qtyInput.value = String(item.quantity);
    qtyInput.setAttribute("aria-label", "Quantity of " + item.name);

    var plus = document.createElement("button");
    plus.type = "button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", "Increase quantity of " + item.name);

    stepper.append(minus, qtyInput, plus);

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "Delete";

    function syncLabels() {
      commentInput.setAttribute("aria-label", "Comment for " + item.name);
      qtyInput.setAttribute("aria-label", "Quantity of " + item.name);
      minus.setAttribute("aria-label", "Decrease quantity of " + item.name);
      plus.setAttribute("aria-label", "Increase quantity of " + item.name);
      remove.setAttribute("aria-label", "Delete " + item.name);
    }
    syncLabels();

    function setQuantity(next) {
      if (model.parseQuantity(next) === null) return;
      qtyInput.value = String(next);
      minus.disabled = next === 0;
      if (next === item.quantity) return;
      item.quantity = next;
      item.updated = model.today();
      scheduleSave();
    }

    minus.addEventListener("click", function () {
      var current = model.parseQuantity(qtyInput.value);
      var base = current === null ? item.quantity : current;
      if (base <= 0) return;
      setQuantity(base - 1);
    });

    plus.addEventListener("click", function () {
      var current = model.parseQuantity(qtyInput.value);
      var base = current === null ? item.quantity : current;
      if (base >= Number.MAX_SAFE_INTEGER) return;
      setQuantity(base + 1);
    });

    qtyInput.addEventListener("change", function () {
      var next = model.parseQuantity(qtyInput.value);
      if (next === null) {
        qtyInput.value = String(item.quantity);
        return;
      }
      setQuantity(next);
    });

    nameInput.addEventListener("change", function () {
      var next = model.cleanName(nameInput.value);
      nameInput.value = next || item.name;
      if (!next || next === item.name) return;
      if (model.duplicateOf(items, next, item)) {
        nameInput.value = item.name;
        setMode("error", "You already have a part with this name.");
        return;
      }
      item.name = next;
      item.updated = model.today();
      syncLabels();
      scheduleSave();
      applyFilter();
    });

    nameInput.addEventListener("input", function () {
      nameInput.setCustomValidity("");
    });

    function originalComment() {
      return commentInput.dataset.original === undefined ? item.comment : commentInput.dataset.original;
    }

    commentInput.addEventListener("input", function () {
      if (commentInput.value === originalComment()) {
        item.comment = originalComment();
        item.updated = commentInput.dataset.updated || "";
      } else {
        item.comment = commentInput.value;
        item.updated = model.today();
      }
      scheduleSave();
    });

    commentInput.addEventListener("change", function () {
      var next = model.cleanComment(commentInput.value);
      commentInput.value = next;
      if (next === originalComment()) {
        item.comment = originalComment();
        item.updated = commentInput.dataset.updated || "";
      } else if (next !== item.comment || !item.updated) {
        item.comment = next;
        item.updated = model.today();
      }
      scheduleSave();
    });

    function onKey(event) {
      if (event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      } else if (event.key === "Escape") {
        if (event.currentTarget === nameInput) nameInput.value = item.name;
        if (event.currentTarget === commentInput) {
          commentInput.value = commentInput.dataset.original || "";
          item.comment = commentInput.value;
          item.updated = commentInput.dataset.updated || "";
        }
        if (event.currentTarget === qtyInput) qtyInput.value = String(item.quantity);
        event.currentTarget.blur();
        scheduleSave();
      }
    }

    commentInput.addEventListener("focus", function () {
      commentInput.dataset.original = item.comment;
      commentInput.dataset.updated = item.updated || "";
    });
    nameInput.addEventListener("keydown", onKey);
    commentInput.addEventListener("keydown", onKey);
    qtyInput.addEventListener("keydown", onKey);

    remove.addEventListener("click", function () {
      if (!remove.classList.contains("is-confirming")) {
        arm(remove);
        return;
      }
      disarm();
      var at = items.indexOf(item);
      if (at === -1) return;
      items.splice(at, 1);
      renderList();
      scheduleSave();
    });

    li.append(nameInput, stepper, commentInput, remove);
    return li;
  }

  function scheduleSave() {
    var text = model.serialize(items);
    if (savedText && text === savedText) {
      dirty = false;
      window.clearTimeout(saveTimer);
      writeCache();
      if (getToken()) setMode("saved", "Saved to GitHub");
      else setMode("local", "Not saving to GitHub yet");
      return;
    }
    dirty = true;
    writeCache();
    if (!getToken()) {
      setMode("local");
      return;
    }
    setMode("saving");
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      void flushSave(false);
    }, 800);
  }

  async function flushSave(keepalive) {
    window.clearTimeout(saveTimer);
    if (!getToken() || !dirty) return;
    if (saving) {
      pending = true;
      return;
    }
    var snapshot = model.serialize(items);
    saving = true;
    setMode("saving");
    try {
      var target = effectiveRepo();
      await github.saveInventoryFile({
        owner: target.owner,
        repo: target.repo,
        branch: target.branch,
        path: target.path,
        token: getToken(),
        content: snapshot,
        keepalive: keepalive,
      });
      if (model.serialize(items) !== snapshot) {
        pending = true;
      } else {
        dirty = false;
        savedText = snapshot;
        writeCache();
        setMode("saved", "Saved to GitHub");
      }
    } catch (err) {
      setMode("error", friendlyError(err));
    } finally {
      saving = false;
      if (pending) {
        pending = false;
        await flushSave(keepalive);
      }
    }
  }

  function commitOpenField() {
    var active = document.activeElement;
    if (active && active.matches && active.matches("input, textarea")) active.blur();
  }

  function onHide() {
    commitOpenField();
    if (hideFlushStarted) return;
    hideFlushStarted = true;
    void flushSave(true);
  }

  function readTokenInput() {
    return tokenInput.value.trim().replace(/^Bearer\s+/i, "").replace(/\s+/g, "");
  }

  function validRepoPiece(value) {
    return /^[A-Za-z0-9_.-]+$/.test(value) && value.length <= 100;
  }

  function validBranch(value) {
    return (
      /^[A-Za-z0-9._/-]+$/.test(value) &&
      value.indexOf("..") === -1 &&
      value.charAt(0) !== "/" &&
      value.charAt(value.length - 1) !== "/" &&
      value.length <= 150
    );
  }

  function formTarget() {
    var owner = ownerInput.value.trim();
    var repo = repoInput.value.trim();
    var branch = branchInput.value.trim() || "main";
    if (!validRepoPiece(owner) || !validRepoPiece(repo)) {
      throw github.GitHubError("Use the GitHub username and repository name, like finnmcsherry21 and hardware-tracker.", 0);
    }
    if (!validBranch(branch)) {
      throw github.GitHubError("Branch should look like main.", 0);
    }
    return { owner: owner, repo: repo, branch: branch, path: "inventory.json" };
  }

  function resultMessage(text, state) {
    setupResult.textContent = text;
    setupResult.dataset.state = state || "";
  }

  function updateReadmeLink() {
    var owner = ownerInput.value.trim() || effectiveRepo().owner;
    var repo = repoInput.value.trim() || effectiveRepo().repo;
    readmeLink.href =
      "https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "#save-changes-to-github";
  }

  function fillRepoForm() {
    var repo = effectiveRepo();
    ownerInput.value = repo.owner;
    repoInput.value = repo.repo;
    branchInput.value = repo.branch;
    tokenInput.value = "";
    showToken.checked = false;
    tokenInput.type = "password";
    var saved = !!getToken();
    tokenInput.placeholder = saved ? "Token saved — paste a new one to replace it" : "github_pat_…";
    forgetButton.hidden = !saved;
    reloadButton.hidden = !saved;
    resultMessage("", "");
    updateReadmeLink();
  }

  function storeRepo(target) {
    return storageSet(REPO_KEY, JSON.stringify({ owner: target.owner, repo: target.repo, branch: target.branch }));
  }

  async function saveTokenAndCheck() {
    var target;
    try {
      target = formTarget();
    } catch (err) {
      resultMessage(err.message, "error");
      return;
    }
    var candidate = readTokenInput() || getToken();
    if (!candidate || candidate.length < 20 || candidate.length > 2000) {
      resultMessage("Paste the whole token GitHub gave you.", "error");
      return;
    }
    saveTokenButton.disabled = true;
    resultMessage("Checking…", "");
    try {
      await github.fetchRepo({ owner: target.owner, repo: target.repo, token: candidate });
      var file = null;
      try {
        file = await github.fetchInventoryFile({
          owner: target.owner,
          repo: target.repo,
          branch: target.branch,
          path: target.path,
          token: candidate,
        });
      } catch (err) {
        if (!err || err.status !== 404) throw err;
      }
      if (!storageSet(TOKEN_KEY, candidate) || !storeRepo(target)) {
        resultMessage("This browser didn't store the token. Private mode can block that.", "error");
        return;
      }
      tokenInput.value = "";
      forgetButton.hidden = false;
      reloadButton.hidden = false;
      tokenInput.placeholder = "Token saved — paste a new one to replace it";
      if (!file) {
        resultMessage("Connected. inventory.json isn't on that branch yet. Your next edit will create it.", "ok");
        renderStatus();
        return;
      }
      var remoteItems;
      try {
        remoteItems = model.parseInventory(file.text);
      } catch (err) {
        resultMessage(err.message, "error");
        renderStatus();
        return;
      }
      var remoteText = model.serialize(remoteItems);
      var localText = model.serialize(items);
      if (dirty && remoteText !== localText) {
        var keepLocal = window.confirm("This browser has edits that aren't in the repo. Save them to GitHub now?");
        if (!keepLocal) {
          items = remoteItems;
          dirty = false;
          writeCache();
          renderList();
          setMode("saved", "Loaded from GitHub");
        }
        resultMessage(keepLocal ? "Connected. Saving this browser's list…" : "Connected. Loaded the list from GitHub.", "ok");
        if (keepLocal) await flushSave(false);
        return;
      }
      items = remoteItems;
      dirty = false;
      writeCache();
      renderList();
      setMode("saved", "Loaded from GitHub");
      resultMessage("Connected. This page can update inventory.json.", "ok");
    } catch (err) {
      if (err && err.status === 403) {
        storageSet(TOKEN_KEY, candidate);
        storeRepo(target);
        forgetButton.hidden = false;
        reloadButton.hidden = false;
        renderStatus();
      }
      resultMessage(friendlyError(err), "error");
    } finally {
      saveTokenButton.disabled = false;
    }
  }

  async function reloadFromGitHub() {
    var token = getToken();
    if (!token) {
      resultMessage("Save a token first.", "error");
      return;
    }
    if (dirty && !window.confirm("Replace the list on this device with inventory.json from GitHub?")) return;
    var target;
    try {
      target = formTarget();
    } catch (err) {
      resultMessage(err.message, "error");
      return;
    }
    reloadButton.disabled = true;
    resultMessage("Loading…", "");
    try {
      var file = await github.fetchInventoryFile({
        owner: target.owner,
        repo: target.repo,
        branch: target.branch,
        path: target.path,
        token: token,
      });
      items = model.parseInventory(file.text);
      dirty = false;
      storeRepo(target);
      writeCache();
      searchEl.value = "";
      renderList();
      setMode("saved", "Loaded from GitHub");
      resultMessage("Loaded the list from GitHub.", "ok");
    } catch (err) {
      resultMessage(friendlyError(err), "error");
    } finally {
      reloadButton.disabled = false;
    }
  }

  function exportFile() {
    commitOpenField();
    var blob = new Blob([model.serialize(items)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "inventory.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function readChosenFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ""));
      };
      reader.onerror = function () {
        reject(new Error("Couldn't read that file."));
      };
      reader.readAsText(file);
    });
  }

  async function importFile(file) {
    var text = await readChosenFile(file);
    var next = model.parseInventory(text);
    if (items.length && !window.confirm("Replace the current list with this file?")) return;
    items = next;
    searchEl.value = "";
    renderList();
    scheduleSave();
    setNotice("");
  }

  addForm.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!addForm.reportValidity()) return;
    var name = model.cleanName(addName.value);
    if (!name) {
      addName.setCustomValidity("Add a name.");
      addName.reportValidity();
      return;
    }
    if (model.duplicateOf(items, name, null)) {
      addName.setCustomValidity("You already have a part with this name.");
      addName.reportValidity();
      return;
    }
    var quantity = model.parseQuantity(addQty.value);
    if (quantity === null) {
      addQty.setCustomValidity("Enter a whole number, 0 or more.");
      addQty.reportValidity();
      return;
    }
    items.unshift({
      name: name,
      quantity: quantity,
      comment: model.cleanComment(addComment.value),
      updated: model.today(),
    });
    addName.value = "";
    addComment.value = "";
    addQty.value = "1";
    searchEl.value = "";
    renderList();
    scheduleSave();
    addName.focus();
  });

  addName.addEventListener("input", function () {
    addName.setCustomValidity("");
  });
  addQty.addEventListener("input", function () {
    addQty.setCustomValidity("");
  });

  searchEl.addEventListener("input", applyFilter);
  searchEl.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      searchEl.value = "";
      applyFilter();
    }
  });

  exportButton.addEventListener("click", exportFile);
  importButton.addEventListener("click", function () {
    importInput.click();
  });
  importInput.addEventListener("change", function () {
    var file = importInput.files && importInput.files[0];
    importInput.value = "";
    if (!file) return;
    importFile(file).catch(function (err) {
      setMode("error", err.message || "Couldn't import that file.");
    });
  });

  setupButton.addEventListener("click", function () {
    if (typeof setupDialog.showModal !== "function") {
      setNotice("This browser can't open the setup box. Use a current Chrome, Safari, or Firefox.");
      return;
    }
    fillRepoForm();
    setupDialog.showModal();
    tokenInput.focus();
  });

  document.getElementById("setup-close").addEventListener("click", function () {
    setupDialog.close();
  });

  setupDialog.addEventListener("click", function (event) {
    if (event.target !== setupDialog) return;
    var rect = setupDialog.getBoundingClientRect();
    var inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) setupDialog.close();
  });

  setupForm.addEventListener("submit", function (event) {
    event.preventDefault();
    void saveTokenAndCheck();
  });

  showToken.addEventListener("change", function () {
    tokenInput.type = showToken.checked ? "text" : "password";
  });

  ownerInput.addEventListener("input", updateReadmeLink);
  repoInput.addEventListener("input", updateReadmeLink);

  forgetButton.addEventListener("click", function () {
    storageRemove(TOKEN_KEY);
    fillRepoForm();
    resultMessage("Token forgotten on this browser.", "ok");
    if (dirty) setMode("local");
    else setMode("local", "Not saving to GitHub yet");
  });

  reloadButton.addEventListener("click", function () {
    void reloadFromGitHub();
  });

  document.addEventListener("pointerdown", function (event) {
    if (armed && !armed.contains(event.target)) disarm();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") disarm();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") onHide();
    else hideFlushStarted = false;
  });
  window.addEventListener("pagehide", onHide);

  async function loadStaticFile() {
    var url = new URL("inventory.json", document.baseURI);
    var res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("status " + res.status);
    return model.parseInventory(await res.text());
  }

  function useItems(next, nextDirty) {
    items = next;
    dirty = nextDirty;
    if (!nextDirty) savedText = model.serialize(items);
    writeCache();
    renderList();
  }

  async function boot() {
    countEl.textContent = "Loading…";
    statusEl.textContent = "Loading…";
    var cache = readCache();
    var token = getToken();

    if (cache && cache.dirty) {
      useItems(cache.items, true);
      setNotice("");
      if (token) await flushSave(false);
      else setMode("local");
      return;
    }

    var tokenProblem = "";
    if (token) {
      var target = effectiveRepo();
      try {
        var file = await github.fetchInventoryFile({
          owner: target.owner,
          repo: target.repo,
          branch: target.branch,
          path: target.path,
          token: token,
        });
        useItems(model.parseInventory(file.text), false);
        setNotice("");
        setMode("saved", "Loaded from GitHub");
        return;
      } catch (err) {
        if (err && err.status === 404) {
          tokenProblem = "Connected, but inventory.json isn't on that branch yet. Your next edit will create it.";
        } else {
          tokenProblem = friendlyError(err);
        }
      }
    }

    try {
      useItems(await loadStaticFile(), false);
      setNotice("");
      if (tokenProblem) {
        var fileMissing = tokenProblem.indexOf("isn't on that branch") !== -1;
        setMode(fileMissing ? "local" : "error", tokenProblem);
      } else setMode("local", "Not saving to GitHub yet");
      return;
    } catch (err) {
      if (cache) {
        useItems(cache.items, false);
        setNotice("Couldn't read inventory.json. Showing the copy saved in this browser.");
      } else {
        items = model.normalize(model.SEED);
        dirty = false;
        savedText = model.serialize(items);
        renderList();
        var filePage = location.protocol === "file:";
        setNotice(
          filePage
            ? "This page was opened as a file, so the browser couldn't read inventory.json. Use the GitHub Pages link, or run python3 -m http.server in this folder. Showing the example parts."
            : err && err.message && (err.message.indexOf("inventory.json") === 0 || err.message.indexOf("Part ") === 0)
              ? err.message
              : "Couldn't read inventory.json, so these are the example parts."
        );
      }
      if (tokenProblem) setMode("error", tokenProblem);
      else setMode("local", "Not saving to GitHub yet");
    }
  }

  boot().catch(function (err) {
    setNotice(err && err.message ? err.message : "Something went wrong loading the list.");
  });
})();
