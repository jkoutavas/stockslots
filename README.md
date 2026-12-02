## Stock Slots

_Last Updated on December 2, 2026_

Try your luck at having our slot machine pick a stock quote for you!

Stock Slots originated from a joke I was sharing with some fellow engineering friends on the subject of picking out stocks. Some claim its an art, some others, a science, and I claimed whimsically "It's all random." One thought led to another and the concept of Stock Slots was born.

![Stock Slots screenshot](docs/screenshot.png)

## Demo

You can try it out yourself here at <https://heynow.com/stockslots/>.

**Controls:** click **Spin** or press **Space** to spin (the button is locked until every reel has settled). Press **M**, or click *Sound on/off* under the version number, to mute; the setting is remembered in your browser. Hover over (or tap) a tile after a spin to see the company behind a winning ticker, or what a Wild, Bull or Bear does.

### How to play

You start with $10,000 and each spin costs $100. The reels show 4 rows of 5 tiles, and every row is a pay line.

* **Tickers:** a run of 2 to 5 touching tiles on a line that spells a stock ticker wins **one share** of that company at its listed price. The result shows the company, for example `AAPL (Apple) $354.00`. Blanks and Bears break a run, and a run that fits several tickers (thanks to wilds) pays the best one.
* **Wild** (the *?* tile): stands in for any letter. A run needs at least one real letter.
* **Bull:** a wild that also **doubles** the ticker it's part of (×2 for 1 Bull, ×4 for 2, and so on).
* **Bear:** not a wild. It breaks runs, and each Bear on a line **halves** every ticker won on that line. Bulls and Bears cancel one for one: a word with 1 Bull on a line with 1 Bear pays ×1.
* **Bull Run!** 3 or more Bulls on one line pays a bonus of 10 / 25 / 100 bets (3 / 4 / 5 Bulls), whether or not they spell anything.
* **Bear Market!** 3 or more Bears on one line crash it: its tickers pay nothing and the line costs one more bet ($100).

Put simply, a word pays `price × 2^(Bulls in the word − Bears on its line)`. Each Bull and Bear has its own sound when it lands, and a win that a Bull boosted or a Bear dragged down gets an extra cue (a fanfare for a Bull Run, a crash for a Bear Market). Mute (M) silences them all.

**Balance**, from `node tools/simulate.js` (50,000 spins with the game's own rules, averaged over five seeds): about 26.6% of spins (1 in 3.8) spell a ticker, and 11.6% (1 in 8.6) spell one with real letters only, no Wild or Bull. About 1 in 10 spins has a ticker of 3 letters or more, and about 30% of all tickers are that long. The game returns about 96-97% of what you bet; a typical win is about $200 and the top 10% are $850 or more. A Bull Run comes about every 600 spins and a Bear Market about every 80 (it costs one extra bet). Of 1,000 simulated players who make 200 spins, about 42% finish ahead and fewer than 1% go broke.


## The Repository

I made the source code available to the public because it's fun to do. The vast majority of my work has been done for customers' closed source commercial products. Stock Slots is a chance to share something I've worked on.

Stock Slots is written in JavaScript using [Cocos Creator](https://www.cocos.com/en/creator) which is a real handy tool for building and deploying a web app of this size -- not quite a full game, moreso a toy, Stock Slots lended itself well to trying out Cocos Creator. Historically, I had done our iOS word puzzle app, [Wordstro](https://apps.apple.com/us/app/wordstro/id432801867) in Cocos and Objective C.

Source: <https://github.com/jkoutavas/stockslots>

* Version

0.9 -- initial release to the public, we're strictly an alpha at this point

### Repository layout

| Path | What's there |
|---|---|
| `CocosCreator/StockSlots/` | The Cocos Creator 1.5.2 project: `assets/Script/Machine.js` (the machine: reels, display, highlights, hover info), `GameRules.js` (pay rules, Bulls and Bears, reel strip mix), `ReelPhysics.js` (reel motion), `SoundFX.js` (synthesized sound effects) and `Reel.js`, `assets/StockSlots.fire` (scene), `assets/Reel.anim` (the original 2017 reel animation, no longer played), `assets/Texture/` and `assets/resources/` (art + `companylist.json`) |
| `artwork_source/` | Photoshop sources for the cabinet, bull, bear and wild symbols |
| `web-runtime/` | The static Cocos Creator 1.5.2 web runtime (engine, page shell, built-in images) from the 2017 build |
| `tools/devbuild.py` | Builds and serves the game without Cocos Creator |
| `tools/refresh_companylist.py` | Refreshes the stock prices in `companylist.json` |
| `tools/simulate.js` | Plays thousands of spins with the game's rules to check its balance |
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
python3 tools/devbuild.py --serve --host 0.0.0.0   # also reachable from a phone on your Wi-Fi
```

**Trying it on a phone:** on desktop and in landscape the page shows the full 16:9 scene (cabinet plus the Las Vegas backdrop), scaled to fit; on portrait phones it drops the backdrop and frames the square cabinet alone, so it fills the screen width. Small screens also lose the page header/footer and frame, and stays inside the notch and home-bar safe areas. To preview on a desktop, open <http://localhost:8000/> in Safari's Responsive Design Mode (Develop > Enter Responsive Design Mode) or Chrome's device toolbar. To try a real phone, run with `--host 0.0.0.0` and open `http://<your Mac's IP>:8000/` on the phone (Wi-Fi IP: `ipconfig getifaddr en0`). The page layout lives in `web-runtime/index.html`, `style-desktop.css` and `main.js`.

**Caching:** heynow.com sends no `Cache-Control`, so browsers (Safari especially) can keep reusing files from an earlier deploy. `devbuild.py` therefore stamps every URL with its file's content hash: `index.html`'s stylesheet and scripts get `?v=<hash>`, and `main.js` adds `?v=<hash>` (from `settings.fileHashes`) to everything the engine downloads, including `companylist.json`. A changed file always has a new URL; unchanged files stay cached. `index.html` itself can't be stamped this way, so it is the one file that relies on the server's revalidation. If `companylist.json` ever loads in the old 2017 format or with no usable companies, the game retries once without the cache, then logs a clear console error and shows "Could not load the stock list" instead of spinning letterless reels.

**What you can change without Cocos Creator:**

* Game logic: `CocosCreator/StockSlots/assets/Script/Machine.js`
* Pay rules, Bull/Bear bonuses, bet, bankroll and the reel strip mix: `GameRules.js` (run `node tools/simulate.js` after changing them; Node.js only, no installs)
* Reel motion (wind-up, launch, cruise, staggered stops, overshoot and bounce): the timings at the top of `ReelPhysics.js`
* Sound effects: `SoundFX.js`, all synthesized with the Web Audio API (no audio files)
* Stock data: `CocosCreator/StockSlots/assets/resources/companylist.json` (see [Stock data](#stock-data))
* Art: replace the PNGs in `assets/Texture/` or `assets/resources/` (keep the same size, or update the sizes in the matching `.png.meta`)
* Scene layout: `assets/StockSlots.fire` is plain JSON (node positions, colors, label text, and so on), so small edits work by hand

Adding new nodes, components or assets by hand also means writing their `.meta` files (each asset has a uuid).

To debug, use the browser's developer tools on <http://localhost:8000/>. The scripts appear, unminified, in `src/project.js`.

Stock Slots was originally built in 2017 with Cocos Creator 1.5.2, which is why the project lives in `CocosCreator/` with `.fire` and `.meta` files; `web-runtime/` bundles that version's web engine, so no editor is needed.

### Stock data

Stock data is still "hard coded" into the app, in `assets/resources/companylist.json`. Phase II of the app will have a GraphQL interface to a stock quote server.

The list holds 558 well-known US-listed companies: 490 from the S&P 500 and NASDAQ-100 plus 68 other household names (Toyota, TSMC, Spotify, Roblox and so on), across tech, finance, consumer, health care, energy, industrials and more. It leaves out 1-letter tickers (F, T, V, C...), class-share tickers with a dot (BRK.B, BF.B), and stocks over $1,000 a share. Each entry has a 2-5 letter ticker (the tiles), a short display name, a sector, and the last price, which is also the payout:

```json
{"asOf": "2026-12-01", "source": "...", "companies": [
{"symbol": "AAPL", "name": "Apple", "sector": "Technology", "price": 354.0},
...
]}
```

To refresh the prices (Python 3, no installs; it uses Yahoo Finance's public chart data):

```sh
python3 tools/refresh_companylist.py            # update prices in place
python3 tools/refresh_companylist.py --dry-run  # just show what would change
```

The script drops tickers that no longer trade, have gone quiet for more than 10 days, or cost more than $1,000 a share (they'd overpay against the $100 bet). To change which companies are in play, edit the list (or pass `--seed list.tsv` with `SYMBOL<tab>Name<tab>Sector` lines) and run it again; then run `node tools/simulate.js` to check the balance still feels right. 1-letter tickers aren't used, since a ticker needs at least 2 tiles.

The 2017 list was that year's NASDAQ company list: over 3,000 mostly small companies with a median price of about $17, played against a $5 bet. Today's well-known names have a median price of about $130, so the bet and bankroll went up to $100 and $10,000. Winning a real share stays fun, and the game returns roughly what you put in (see **Balance** above).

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
