// Pure inventory helpers. No browser APIs. Used by the page and by tests.
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HardwareModel = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  var SEED = [
    {
      name: "Arduino Nano",
      quantity: 2,
      comment: "Example item - delete me",
      updated: "2026-12-01",
    },
    {
      name: "SG90 servo",
      quantity: 4,
      comment: "Example item - delete me",
      updated: "2026-12-01",
    },
    {
      name: "M3x8 socket head screw",
      quantity: 25,
      comment: "Example item - delete me",
      updated: "2026-12-01",
    },
  ];

  function cleanName(value) {
    if (typeof value !== "string") return "";
    return value.replace(/\s+/g, " ").trim();
  }

  function cleanComment(value) {
    if (typeof value !== "string") return "";
    return value.trim();
  }

  function parseQuantity(value) {
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value) || value < 0) return null;
      return value;
    }
    if (typeof value === "string" && /^\d+$/.test(value.trim())) {
      var n = Number(value.trim());
      if (!Number.isSafeInteger(n)) return null;
      return n;
    }
    return null;
  }

  function isIsoDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split("-");
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    var date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }

  function today(now) {
    var date = now instanceof Date ? now : new Date();
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1);
    var d = String(date.getDate());
    if (m.length < 2) m = "0" + m;
    if (d.length < 2) d = "0" + d;
    return y + "-" + m + "-" + d;
  }

  function normalize(data) {
    if (!Array.isArray(data)) {
      throw new Error("inventory.json should be a list of parts.");
    }
    return data.map(function (row, index) {
      var where = "Part " + (index + 1);
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw new Error(where + " should be an object with a name, quantity, and comment.");
      }
      if (typeof row.name !== "string") {
        throw new Error(where + " needs a name.");
      }
      var name = cleanName(row.name);
      if (!name) throw new Error(where + " needs a name.");
      if (name.length > 120) throw new Error(where + " has a name longer than 120 characters.");
      var quantity = parseQuantity(row.quantity);
      if (quantity === null) {
        throw new Error(where + ' ("' + name + '") needs a quantity that is a whole number, 0 or more.');
      }
      if (row.comment != null && typeof row.comment !== "string") {
        throw new Error(where + ' ("' + name + '") has a comment that is not text.');
      }
      var comment = cleanComment(row.comment == null ? "" : row.comment);
      if (comment.length > 400) {
        throw new Error(where + ' ("' + name + '") has a comment longer than 400 characters.');
      }
      var updated = "";
      if (row.updated != null && row.updated !== "") {
        if (typeof row.updated !== "string" || !isIsoDate(row.updated)) {
          throw new Error(where + ' ("' + name + '") has an updated date that should look like 2026-12-01.');
        }
        updated = row.updated;
      }
      return { name: name, quantity: quantity, comment: comment, updated: updated };
    });
  }

  function parseInventory(text) {
    var data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error("inventory.json isn't valid JSON.");
    }
    return normalize(data);
  }

  function serialize(items) {
    var clean = items.map(function (item) {
      var out = {
        name: item.name,
        quantity: item.quantity,
        comment: item.comment || "",
      };
      if (isIsoDate(item.updated)) out.updated = item.updated;
      return out;
    });
    return JSON.stringify(clean, null, 2) + "\n";
  }

  function duplicateOf(items, name, except) {
    var key = cleanName(name).toLowerCase();
    if (!key) return null;
    for (var i = 0; i < items.length; i++) {
      if (items[i] === except) continue;
      if (items[i].name.toLowerCase() === key) return items[i];
    }
    return null;
  }

  function matches(item, query) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().indexOf(q) !== -1 || String(item.comment || "").toLowerCase().indexOf(q) !== -1;
  }

  return {
    SEED: SEED,
    cleanName: cleanName,
    cleanComment: cleanComment,
    parseQuantity: parseQuantity,
    isIsoDate: isIsoDate,
    today: today,
    normalize: normalize,
    parseInventory: parseInventory,
    serialize: serialize,
    duplicateOf: duplicateOf,
    matches: matches,
  };
});
