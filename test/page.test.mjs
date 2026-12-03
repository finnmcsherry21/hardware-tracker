import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("the page is a static site with the editing controls", () => {
  const html = read("index.html");
  for (const id of [
    "add-form",
    "add-name",
    "add-qty",
    "add-comment",
    "add-datasheet",
    "add-submit",
    "tabs",
    "search",
    "list",
    "count",
    "status",
    "setup-button",
    "setup",
    "token",
    "owner",
    "repo",
    "branch",
    "export",
    "import-button",
    "import-file",
  ]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.doesNotMatch(html, /data-section="gear"/);
  for (const section of ["parts", "tools"]) {
    assert.match(html, new RegExp('data-section="' + section + '"'));
  }
  assert.match(html, /styles\.css/);
  assert.match(html, /model\.js/);
  assert.match(html, /github\.js/);
  assert.match(html, /app\.js/);
  assert.equal(fs.existsSync(path.join(root, ".nojekyll")), true);
});

test("the readme explains pages, the token, and the file", () => {
  const readme = read("README.md");
  assert.match(readme, /https:\/\/finnmcsherry21\.github\.io\/hardware-tracker\//);
  assert.match(readme, /Deploy from a branch/);
  assert.match(readme, /Fine-grained tokens/);
  assert.match(readme, /Contents/);
  assert.match(readme, /Read and write/);
  assert.match(readme, /localStorage/);
  assert.match(readme, /python3 -m http\.server/);
  assert.match(readme, /raw\.githubusercontent\.com\/finnmcsherry21\/hardware-tracker\/main\/inventory\.json/);
  assert.match(readme, /Export/);
  assert.match(readme, /Import/);
});
