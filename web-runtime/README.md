# web-runtime/

The static parts of the original 2017 Stock Slots web build, made by Cocos Creator 1.5.2 (`web-desktop` template). `tools/devbuild.py` copies them into `build/web-desktop/` next to the files it generates from `CocosCreator/StockSlots/assets/`.

| File | What it is |
|---|---|
| `cocos2d-js-min.js` | Cocos Creator 1.5.2 engine (minified, `cc.ENGINE_VERSION = "1.5.2"`) |
| `index.html`, `main.js` | Creator's web-desktop page and boot script (loads `src/settings.js`, the engine, then `src/project.js`) |
| `style-desktop.css`, `style-mobile.css`, `splash.png` | page styling and loading splash |
| `res/raw-internal/image/*.png` | engine built-in images (default button/panel/scrollbar) used by the scene |
| `internal-assets.json` | uuids and sprite-frame data for those built-in images (not copied to the build) |

These files were recovered byte-for-byte from the live deployment at https://heynow.com/stockslots/. Don't edit them unless you mean to change the engine or page shell.
