## Stock Slots

_Last Updated on December 1, 2026_

Try your luck at having our slot machine pick a stock quote for you!

Stock Slots originated from a joke I was sharing with some fellow engineering friends on the subject of picking out stocks. Some claim its an art, some others, a science, and I claimed whimsically "It's all random." One thought led to another and the concept of Stock Slots was born.

![Stock Slots screenshot](docs/screenshot.png)

## Demo

You can try it out yourself here at <https://heynow.com/stockslots/>.

**Controls:** click **Spin** or press **Space** to spin (the button is locked until every reel has settled). Press **M**, or click *Sound on/off* under the version number, to mute; the setting is remembered in your browser.


## The Repository

I made the source code available to the public because it's fun to do. The vast majority of my work has been done for customers' closed source commercial products. Stock Slots is a chance to share something I've worked on.

Stock Slots is written in JavaScript using [Cocos Creator](https://www.cocos.com/en/creator) which is a real handy tool for building and deploying a web app of this size -- not quite a full game, moreso a toy, Stock Slots lended itself well to trying out Cocos Creator. Historically, I had done our iOS word puzzle app, [Wordstro](https://apps.apple.com/us/app/wordstro/id432801867) in Cocos and Objective C.

Source: <https://github.com/jkoutavas/stockslots>

* Version

0.7 -- initial release to the public, we're strictly an alpha at this point

### Repository layout

| Path | What's there |
|---|---|
| `CocosCreator/StockSlots/` | The Cocos Creator 1.5.2 project: `assets/Script/Machine.js` (game logic), `ReelPhysics.js` (reel motion), `SoundFX.js` (synthesized sound effects) and `Reel.js`, `assets/StockSlots.fire` (scene), `assets/Reel.anim` (the original 2017 reel animation, no longer played), `assets/Texture/` and `assets/resources/` (art + `companylist.json`) |
| `artwork_source/` | Photoshop sources for the cabinet, bull, bear and wild symbols |
| `web-runtime/` | The static Cocos Creator 1.5.2 web runtime (engine, page shell, built-in images) from the 2017 build |
| `tools/devbuild.py` | Builds and serves the game without Cocos Creator |
| `tools/bump_version.py`, `VERSION` | The game's version number and the script that bumps it |
| `.github/workflows/deploy.yml` | The Bump Version and Deploy GitHub Action |
| `build/web-desktop/` | Generated web build (git-ignored) |

## Local Development

You don't need Cocos Creator to run or work on Stock Slots.

**Prerequisites:** Python 3.7 or later. It's preinstalled on macOS (`python3 --version`); otherwise get it from <https://www.python.org/downloads/>. There's no `npm install` and nothing else to set up.

**Build and run** (from the repo root):

```sh
python3 tools/devbuild.py --serve --open
```

This builds the game into `build/web-desktop/`, serves it at <http://localhost:8000/>, and opens your browser. While it's running it watches `CocosCreator/StockSlots/assets/` and rebuilds (in well under a second) whenever a file changes; just refresh the browser. Stop it with Ctrl-C.

Other forms:

```sh
python3 tools/devbuild.py                 # build once into build/web-desktop/
python3 tools/devbuild.py --serve         # build + serve + watch, don't open a browser
python3 tools/devbuild.py --serve --port 8080
```

**What you can change without Cocos Creator:**

* Game logic: `CocosCreator/StockSlots/assets/Script/Machine.js`
* Reel motion (wind-up, launch, cruise, staggered stops, overshoot and bounce): the timings at the top of `ReelPhysics.js`
* Sound effects: `SoundFX.js`, all synthesized with the Web Audio API (no audio files)
* Stock data: `CocosCreator/StockSlots/assets/resources/companylist.json` (a NASDAQ company list; `FIELD1` = symbol, `FIELD3` = last sale price, which is also the payout)
* Art: replace the PNGs in `assets/Texture/` or `assets/resources/` (keep the same size, or update the sizes in the matching `.png.meta`)
* Scene layout: `assets/StockSlots.fire` is plain JSON (node positions, colors, label text, and so on), so small edits work by hand

Adding new nodes, components or assets by hand also means writing their `.meta` files (each asset has a uuid).

To debug, use the browser's developer tools on <http://localhost:8000/>. The scripts appear, unminified, in `src/project.js`.

Stock Slots was originally built in 2017 with Cocos Creator 1.5.2, which is why the project lives in `CocosCreator/` with `.fire` and `.meta` files; `web-runtime/` bundles that version's web engine, so no editor is needed.

### Stock data

In this initial version of Stock Slots, Stock Data is "hard coded" into the app (`assets/resources/companylist.json`). Phase II of the app will have a GraphQL interface to a stock quote server.

## Deployment

The live game at <https://heynow.com/stockslots/> is a static web build served from `/var/www/heynow/stockslots/` on the heynow host. The rest of the heynow.com site lives separately, and a deploy touches only the `stockslots/` folder.

### Bump Version and Deploy (GitHub Action)

Deploys go through the **Bump Version and Deploy** workflow (`.github/workflows/deploy.yml`), which only Jay (`jkoutavas`) can run, from `master`:

**Actions → Bump Version and Deploy → Run workflow**

| Input | What it does |
|---|---|
| `version` | Version to release, e.g. `1.0`. Leave blank to auto-bump (`0.5` → `0.6`). Enter the current `VERSION` to release and deploy it as-is with no bump, e.g. to finish a run that failed after its bump commit. If that version already has a GitHub Release, the existing release is redeployed unchanged. |
| `dry_run` | Build and package only: skip the commit, tag, release and deploy. The package is attached to the run as an artifact. Dry runs may use any branch. |

Each run asks Jay to approve the `production` environment, then:

1. bumps the version with `tools/bump_version.py` and builds with `tools/devbuild.py`
2. packages `build/web-desktop/` as `stockslots-vX.Y.tar.gz` plus a `.sha256` checksum
3. commits `Bump version to vX.Y` to `master` (skipped when releasing the current version) and publishes a GitHub Release with the package attached; the release creates the `vX.Y` tag at that commit
4. deploys with AWS SSM `send-command`: the server downloads the release package, verifies its checksum, syncs it into `/var/www/heynow/stockslots/` (removing stale files), and sets `www-data` ownership with 755/644 permissions
5. checks that <https://heynow.com/stockslots/> is up and serving the new version

**One-time setup** (in this repo on GitHub):

1. **Settings → Environments → New environment** named `production`. Under *Deployment protection rules*, turn on **Required reviewers**, add `jkoutavas`, and save. Leave *Deployment branches and tags* at **No restriction**: the workflow itself refuses real deploys from any branch but `master`, and this keeps dry runs from other branches working.
2. In the `production` environment, **Add environment secret** `AWS_DEPLOY_ROLE_ARN` set to the ARN of the GitHub OIDC deploy role from the heynow-environment Terraform.

### Manual deploy (fallback)

```sh
python3 tools/devbuild.py
rsync -avz --delete --exclude '.DS_Store' --rsync-path="sudo -u www-data rsync" \
  build/web-desktop/ heynow:/var/www/heynow/stockslots/
```

`heynow` is the SSH host alias for the server (`ssh heynow`). The `--rsync-path` runs the server side of rsync as `www-data` so the files keep the web server's ownership, the same as the heynow_websites deploy scripts. Add `-n` for a dry run first, and check the result at <https://heynow.com/stockslots/>. A manual deploy doesn't bump the version; run `tools/bump_version.py` and commit first if you want one.

### Versioning

The version lives in `VERSION` and is shown in-game by the `versionLabel` in `StockSlots.fire`. To bump it:

```sh
python3 tools/bump_version.py             # 0.4 -> 0.5 (VERSION, the in-game label, this README)
python3 tools/bump_version.py --version 1.0
python3 tools/bump_version.py --dry-run   # show what would change
```


## Author

* Jay Koutavas, [Heynow Software](https://heynow.com/)


## Project Inspiration

See the introduction at the [top of this README](#stock-slots).

## Changelog

See the [commit history](https://github.com/jkoutavas/stockslots/commits/master).

## License

[MIT](https://opensource.org/license/mit) © Jay Koutavas
