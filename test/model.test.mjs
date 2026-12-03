import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const model = require("../model.js");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("inventory.json is valid and the examples round-trip", () => {
  const file = fs.readFileSync(path.join(root, "inventory.json"), "utf8");
  assert.ok(Array.isArray(model.parseInventory(file)));
  assert.deepEqual(model.normalize(model.SEED), model.SEED);
  assert.deepEqual(model.parseInventory(model.serialize(model.SEED)), model.SEED);
});

test("sections: parts and tools; old files default to parts, old gear loads as tools", () => {
  assert.deepEqual(model.SECTIONS.map((s) => s.id), ["parts", "tools"]);
  assert.equal(model.parseSection(undefined), "parts");
  assert.equal(model.parseSection(""), "parts");
  assert.equal(model.parseSection(" Tools "), "tools");
  assert.equal(model.parseSection("tool"), "tools");
  assert.equal(model.parseSection("GEAR"), "tools");
  assert.equal(model.normalize([{ name: "Glasses", section: "gear", quantity: 1 }])[0].section, "tools");
  assert.equal(model.parseSection("part"), "parts");
  assert.equal(model.parseSection("snacks"), null);
  assert.equal(model.parseSection(3), null);
  const [old] = model.normalize([{ name: "M3 nut", quantity: 8, comment: "" }]);
  assert.equal(old.section, "parts");
  assert.throws(() => model.normalize([{ name: "x", section: "snacks", quantity: 1 }]), /parts or tools/);
  const text = model.serialize([{ name: "Multimeter", section: "Tool", quantity: 1, comment: "" }]);
  assert.match(text, /"section": "tools"/);
  assert.equal(model.countLabel("tools", 1), "1 tool");
  assert.equal(model.countLabel("tools", 3), "3 tools");
  assert.equal(model.countLabel("parts", 0), "0 parts");
});

test("parseQuantity accepts whole numbers and rejects the rest", () => {
  assert.equal(model.parseQuantity(0), 0);
  assert.equal(model.parseQuantity(12), 12);
  assert.equal(model.parseQuantity(" 4 "), 4);
  assert.equal(model.parseQuantity("02"), 2);
  assert.equal(model.parseQuantity(-1), null);
  assert.equal(model.parseQuantity(1.5), null);
  assert.equal(model.parseQuantity("1.0"), null);
  assert.equal(model.parseQuantity(""), null);
  assert.equal(model.parseQuantity("nope"), null);
});

test("names collapse whitespace and duplicates ignore case", () => {
  assert.equal(model.cleanName("  SG90   servo "), "SG90 servo");
  const items = model.normalize(model.SEED);
  assert.equal(model.duplicateOf(items, " arduino   nano ").name, "Arduino Nano");
  assert.equal(model.duplicateOf(items, "bolt"), null);
});

test("normalize rejects a bad file and keeps a hand-written part", () => {
  assert.throws(() => model.normalize({ name: "nope" }), /list of items/);
  assert.throws(() => model.parseInventory("{"), /valid JSON/);
  assert.throws(() => model.normalize([{ name: "Bolt", quantity: -2, comment: "" }]), /whole number/);
  const parsed = model.normalize([{ name: "  M3 nut ", quantity: "8", comment: " spare " }]);
  assert.deepEqual(parsed, [{ name: "M3 nut", section: "parts", quantity: 8, comment: "spare", datasheet: "", updated: "" }]);
  assert.equal(model.serialize(parsed).includes("updated"), false);
});

test("datasheet links are optional and must be http(s)", () => {
  assert.equal(model.cleanDatasheet(undefined), "");
  assert.equal(model.cleanDatasheet("  "), "");
  assert.equal(model.cleanDatasheet(" https://www.ti.com/lit/ds/symlink/lm2596.pdf "), "https://www.ti.com/lit/ds/symlink/lm2596.pdf");
  assert.equal(model.cleanDatasheet("http://example.com/a.pdf"), "http://example.com/a.pdf");
  assert.equal(model.cleanDatasheet("javascript:alert(1)"), null);
  assert.equal(model.cleanDatasheet("ti.com/lm2596.pdf"), null);
  assert.equal(model.cleanDatasheet("https://a b.com"), null);
  assert.equal(model.cleanDatasheet(5), null);
  assert.throws(() => model.normalize([{ name: "x", quantity: 1, datasheet: "nope" }]), /datasheet/);
  const [row] = model.normalize([{ name: "LM2596", quantity: 1, datasheet: "https://www.ti.com/x.pdf" }]);
  assert.equal(row.datasheet, "https://www.ti.com/x.pdf");
  assert.match(model.serialize([row]), /"datasheet": "https:\/\/www\.ti\.com\/x\.pdf"/);
  assert.match(model.serialize([{ name: "Nut", quantity: 1, comment: "" }]), /"datasheet": ""/);
});

test("dates", () => {
  assert.equal(model.isIsoDate("2026-12-01"), true);
  assert.equal(model.isIsoDate("2026-02-31"), false);
  assert.equal(model.isIsoDate("2024-02-29"), true);
  assert.equal(model.isIsoDate("2025-02-29"), false);
  assert.equal(model.today(new Date(2026, 0, 5)), "2026-01-05");
});

test("search matches name or comment", () => {
  const [nano, servo, screw] = model.SEED.filter((item) => item.section === "parts");
  assert.equal(model.matches(nano, " NANO "), true);
  assert.equal(model.matches(servo, "sg90"), true);
  assert.equal(model.matches(screw, "socket head"), true);
  assert.equal(model.matches(screw, "delete me"), true);
  assert.equal(model.matches(nano, "servo"), false);
  assert.equal(model.matches(nano, "   "), true);
});
