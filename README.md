# Hardware tracker

A single-page list of what you have for Arduino and mechatronics projects, in two sections:

- **Parts** — things that go into a build: boards, servos, screws, wire.
- **Tools** — things you build with: soldering iron, multimeter, crimpers.

Each entry has a name, a quantity, a comment, and an optional link to its datasheet.

The list is the file `inventory.json` in this repository. That file is the source of truth. This page edits it. An assistant can read the same file from GitHub when putting together a bill of materials, and skip parts you already have.

## Open the page

After GitHub Pages is turned on, the page is:

**https://finnmcsherry21.github.io/hardware-tracker/**

It works on a laptop and on a phone. Use the same bookmark on both.

### Turn on GitHub Pages (one time)

The repository needs to be **public** for the free Pages site.

1. Open this repository on GitHub.
2. Go to **Settings**, then **Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**. (Not GitHub Actions. This site has no build step.)
4. Set the branch to **main** and the folder to **/ (root)**.
5. Click **Save**.
6. Wait about a minute, then open the link above.

If the Pages settings show a different address, use that one.

### On your computer

From this folder:

```bash
python3 -m http.server
```

Then open http://localhost:8000

Don't double-click `index.html`. Browsers block a file from reading `inventory.json` next to it, so the page would only show the built-in examples.

## Save changes to GitHub

The page can commit `inventory.json` for you. You do this once per browser.

You create a token on GitHub (a password that only works for what you allow). The page stores it in this browser's `localStorage`. It is never written into the repository. On a shared computer, click **Forget token** when you are done. If you follow the steps below, the token can only edit files in this one repository.

1. On GitHub, click your profile picture, then **Settings**.
2. In the left sidebar, open **Developer settings** (near the bottom).
3. Open **Personal access tokens**, then **Fine-grained tokens**.
4. Click **Generate new token**.
5. Name it `hardware tracker`.
6. Set an expiration. A year is fine. When it expires, make a new token and paste it again.
7. Resource owner: your account.
8. Repository access: **Only select repositories**, then choose **hardware-tracker**.
9. Under **Permissions**, open **Repository permissions**. Set **Contents** to **Read and write**. Leave the rest alone.
10. Click **Generate token**.
11. Copy the token. GitHub shows it only once. It starts with `github_pat_`.
12. Open the hardware page, click **Set up saving**, paste the token, and click **Save and check**.

Change a quantity. The page should say **Saved to GitHub**. On GitHub you will see a commit that updates `inventory.json`.

The token is tied to this browser. On your phone, paste it once there too. Or export the file and import it on the phone.

You can ignore **Repository** unless this is a fork. It should be username `finnmcsherry21`, repository `hardware-tracker`, branch `main`. On GitHub Pages the page fills that in from the web address.

## Export and import

Use these if you don't want a token, or you want a backup.

- **Export** downloads `inventory.json` (the same format as the file in the repo).
- **Import** replaces the list with a file you choose. If a token is saved, that list is also written to GitHub.

To update the repo by hand: on GitHub, open `inventory.json`, click the pencil, paste the exported file, and commit.

## The data file

`inventory.json` is a list. One object per item. Names are written the way you would say them out loud.

```json
[
  {
    "name": "Arduino Nano",
    "section": "parts",
    "quantity": 2,
    "comment": "",
    "datasheet": "https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf",
    "updated": "2026-12-01"
  },
  {
    "name": "Soldering iron",
    "section": "tools",
    "quantity": 1,
    "comment": "Pinecil",
    "datasheet": "",
    "updated": "2026-12-01"
  }
]
```

- **name** — what you call it. Required. Names are unique across all sections.
- **section** — `parts` or `tools`. An entry without one counts as `parts`, so older files still load. An entry that says `gear` (an older section) loads as `tools`.
- **quantity** — how many you have. A whole number, 0 or more.
- **comment** — any short note. `""` if you have nothing to say.
- **datasheet** — a link to the datasheet (or the best spec page) for the part, starting with `https://`. `""` when there isn't one, like for screws and hand tools.
- **updated** — the date the page last changed that part, `YYYY-MM-DD`. The page fills this in. You don't edit it.

An assistant can read the raw file here (this address updates as soon as a commit lands):

https://raw.githubusercontent.com/finnmcsherry21/hardware-tracker/main/inventory.json

GitHub Pages itself can lag a minute behind a commit. With a token saved, the page loads the file through the GitHub API, so you see the copy that is actually in the repo.

If the repository is public, anyone can read the file. They cannot change it without a token.

## Using the page

- Pick **Parts** or **Tools** at the top. The page remembers the last one you used.
- Add an item with the form. It goes into the section you're on. Be specific: `M3x8 socket head screw`, `Arduino Nano`, `SG90 servo`.
- The search box filters the current section by name and comment as you type. If nothing matches but something in another section does, the page says where.
- To move an item to another section, use the menu next to **Delete**.
- **+** and **−** change the quantity. You can also type a number.
- Each item has a **Datasheet link** line under the comment. Paste a link there to save it; **Open ↗** opens it in a new tab.
- Edit the name or the comment in place. Click away, or press Enter, to finish. Escape puts the field back.
- **Delete**, then **Confirm**, removes an item. Click somewhere else, or press Escape, to cancel.
- With a token saved, edits are written to `inventory.json` about a second after you stop making changes. The status line says **Saved to GitHub** when the commit lands.
- If a save fails because of the network or GitHub, the page tries again on its own, and again when the connection comes back. Your edits stay in this browser until then.
- If you try to close the tab while a save is still pending, the browser asks first.
- Without a token, the status line says your edits are only in this browser. They are not in `inventory.json` until you set up saving (or export and commit the file by hand).

## If you are changing the code

This is a static site. There is no install and no build. `index.html`, `styles.css`, `app.js`, `model.js`, and `github.js` are the page. `inventory.json` is the data.

```bash
node --test
```
