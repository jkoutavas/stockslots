(function () {

    'use strict';

    var SETTINGS = window._CCSettings || {};

    // ---- cache busting -------------------------------------------------------
    // heynow.com sends no Cache-Control, so a browser may keep reusing files
    // from an earlier deploy (Safari kept a 2017 companylist.json). devbuild.py
    // writes each file's content hash into settings.fileHashes; every URL the
    // page or the engine fetches gets ?v=<hash>, so a changed file is always a
    // new URL and an unchanged one stays cached.
    var FILE_HASHES = SETTINGS.fileHashes || {};
    var BUILD_ID = SETTINGS.buildId || '';
    var PAGE_BASE = window.location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');

    function bust (url) {
        if (typeof url !== 'string' || !url || /^(data|blob):/i.test(url) || /[?&]v=/.test(url)) {
            return url;
        }
        var key = url.split('#')[0].split('?')[0];
        if (key.indexOf(PAGE_BASE) === 0) {
            key = key.slice(PAGE_BASE.length);
        }
        else if (/^([a-z]+:)?\/\//i.test(key)) {
            return url;   // another site: leave it alone
        }
        key = key.replace(/^\.\//, '');
        var v = FILE_HASHES[key] || BUILD_ID;
        return v ? url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + v : url;
    }

    // Every engine download (scene/pack JSON, textures, raw assets such as
    // companylist.json, scripts) goes through cc.loader.downloader.extMap and
    // reads item.url when the request starts. Fetch the busted URL but put the
    // plain one back, since the engine keys its caches (textures) by item.url.
    function installLoaderCacheBusting () {
        var downloader = cc.loader && cc.loader.downloader;
        if (!downloader || !downloader.extMap) {
            return;
        }
        Object.keys(downloader.extMap).forEach(function (type) {
            var handler = downloader.extMap[type];
            if (typeof handler !== 'function' || handler._cacheBusted) {
                return;
            }
            var wrapped = function (item, callback) {
                var url = item && item.url;
                var busted = bust(url);
                if (busted === url) {
                    return handler.call(this, item, callback);
                }
                item.url = busted;
                try {
                    return handler.call(this, item, callback);
                }
                finally {
                    item.url = url;
                }
            };
            wrapped._cacheBusted = true;
            downloader.extMap[type] = wrapped;
        });
    }

    // ---- page layout ---------------------------------------------------------
    // #GameDiv is the engine's frame. Give it an exact pixel size that fits
    // the visible viewport (minus the header/footer when shown, the safe-area
    // padding and the frame border), then let the engine re-read it:
    //   - desktop and landscape: 16:9, capped at 1280x720 (cabinet + Vegas);
    //   - portrait phones: a square, the cabinet alone (Machine.js hides the
    //     Vegas backdrop and centers the cabinet when the view is that narrow).
    // This does not depend on newer CSS (dvh,
    // aspect-ratio, min()), so older iOS Safari (e.g. iPhone SE, iOS 15) gets
    // the same fit; style-desktop.css only provides a first-paint fallback.
    var COMPACT_QUERY = '(max-width: 700px), (max-height: 500px)';
    var CABINET_QUERY = '(max-width: 700px) and (orientation: portrait)';
    var engineStarted = false;

    function px (value) {
        return parseFloat(value) || 0;
    }

    function outerHeight (el) {
        if (!el) {
            return 0;
        }
        var cs = window.getComputedStyle(el);
        if (cs.display === 'none') {
            return 0;
        }
        return el.offsetHeight + px(cs.marginTop) + px(cs.marginBottom);
    }

    function viewportSize () {
        var de = document.documentElement;
        var w = Math.min(window.innerWidth || de.clientWidth, de.clientWidth || window.innerWidth);
        var h = window.innerHeight || de.clientHeight;
        var vv = window.visualViewport;
        if (vv && vv.width > 0 && vv.height > 0 && (!vv.scale || vv.scale <= 1.01)) {
            w = Math.min(w, vv.width);
            h = Math.min(h, vv.height);
        }
        return { width: w, height: h };
    }

    function layoutGameDiv () {
        var div = document.getElementById('GameDiv');
        if (!div || !window.getComputedStyle) {
            return false;
        }
        var compact = window.matchMedia ? window.matchMedia(COMPACT_QUERY).matches : false;
        var cabinetOnly = window.matchMedia ? window.matchMedia(CABINET_QUERY).matches : false;
        var aspect = cabinetOnly ? 1 : 16 / 9;
        var view = viewportSize();
        var body = window.getComputedStyle(document.body);
        var frame = window.getComputedStyle(div);
        var border = px(frame.borderLeftWidth) + px(frame.borderRightWidth);
        var borderY = px(frame.borderTopWidth) + px(frame.borderBottomWidth);
        var gutterX = compact ? 0 : 24;   // keep clear of a desktop scrollbar
        var gutterY = compact ? 0 : 16;
        var chrome = outerHeight(document.querySelector('h1.header')) +
                     outerHeight(document.querySelector('p.footer')) +
                     outerHeight(document.querySelector('.rotate-hint'));
        var availW = view.width - px(body.paddingLeft) - px(body.paddingRight) - border - gutterX;
        var availH = view.height - px(body.paddingTop) - px(body.paddingBottom) - borderY - chrome - gutterY;
        var w = Math.floor(Math.max(0, Math.min(1280, availW, availH * aspect)));
        var h = Math.min(Math.floor(availH), Math.round(w / aspect));
        var width = w + 'px', height = h + 'px';
        if (div.style.width === width && div.style.height === height) {
            return false;
        }
        div.style.width = width;
        div.style.height = height;
        return true;
    }

    // Re-fit the page, then let the engine re-read the frame. Phones report
    // the final size a beat after rotating (and the iOS toolbar changes the
    // visual viewport), so check again shortly after. Both steps are no-ops
    // when nothing changed.
    function syncView () {
        layoutGameDiv();
        if (engineStarted && cc.view && cc.view._resizeEvent) {
            cc.view._resizeEvent();
            // Reframe right away (Machine.js also checks every frame).
            var machine = cc.find && cc.find('Canvas/machine');
            var comp = machine && machine.getComponent('Machine');
            if (comp && comp.onViewResize) {
                comp.onViewResize();
            }
        }
    }
    function syncViewSoon () {
        syncView();
        [100, 300, 700].forEach(function (ms) { setTimeout(syncView, ms); });
    }

    layoutGameDiv();
    window.addEventListener('resize', syncViewSoon);
    window.addEventListener('orientationchange', function () {
        window.scrollTo(0, 0);
        syncViewSoon();
    });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncViewSoon);
    }
    window.addEventListener('load', syncViewSoon);

    function boot () {

        var settings = window._CCSettings;
        window._CCSettings = undefined;

        if ( !settings.debug ) {
            // retrieve minified raw assets
            var rawAssets = settings.rawAssets;
            var assetTypes = settings.assetTypes;
            for (var mount in rawAssets) {
                var entries = rawAssets[mount];
                for (var uuid in entries) {
                    var entry = entries[uuid];
                    var type = entry[1];
                    if (typeof type === 'number') {
                        entry[1] = assetTypes[type];
                    }
                }
            }
        }

        // init engine
        var canvas;

        if (cc.sys.isBrowser) {
            canvas = document.getElementById('GameCanvas');
        }

        function setLoadingDisplay () {
            // Loading splash scene
            var splash = document.getElementById('splash');
            var progressBar = splash.querySelector('.progress-bar span');
            cc.loader.onProgress = function (completedCount, totalCount, item) {
                var percent = 100 * completedCount / totalCount;
                if (progressBar) {
                    progressBar.style.width = percent.toFixed(2) + '%';
                }
            };
            splash.style.display = 'block';
            progressBar.style.width = '0%';

            cc.director.once(cc.Director.EVENT_AFTER_SCENE_LAUNCH, function () {
                splash.style.display = 'none';
            });
        }

        var onStart = function () {
            engineStarted = true;
            cc.view.resizeWithBrowserSize(true);
            // Android: the engine pins <body> to the canvas size on every
            // resize, which would break the centered layout; undo that.
            cc.view.setResizeCallback(function () {
                document.body.style.width = '';
                document.body.style.height = '';
            });
            syncView();
            // UC browser on many android devices have performance issue with retina display
            if (cc.sys.os !== cc.sys.OS_ANDROID || cc.sys.browserType !== cc.sys.BROWSER_TYPE_UC) {
                cc.view.enableRetina(true);
            }
            //cc.view.setDesignResolutionSize(settings.designWidth, settings.designHeight, cc.ResolutionPolicy.SHOW_ALL);

            if (cc.sys.isBrowser) {
                setLoadingDisplay();
            }

            if (cc.sys.isMobile) {
                // Play in whichever way the phone is held. A locked orientation
                // makes the engine rotate the whole canvas 90 degrees, and
                // auto-fullscreen jumps the page on the first tap, so neither.
                cc.view.setOrientation(cc.macro.ORIENTATION_AUTO);
                cc.view.enableAutoFullScreen(false);
            }

            // Limit downloading max concurrent task to 2, 
            // more tasks simultaneously may cause performance draw back on some android system / brwosers.
            // You can adjust the number based on your own test result, you have to set it before any loading process to take effect.
            if (cc.sys.isBrowser && cc.sys.os === cc.sys.OS_ANDROID) {
                cc.macro.DOWNLOAD_MAX_CONCURRENT = 2;
            }

            // init assets
            cc.AssetLibrary.init({
                libraryPath: 'res/import',
                rawAssetsBase: 'res/raw-',
                rawAssets: settings.rawAssets,
                packedAssets: settings.packedAssets
            });

            var launchScene = settings.launchScene;

            // load scene
            if (cc.runtime) {
                cc.director.setRuntimeLaunchScene(launchScene);
            }
            cc.director.loadScene(launchScene, null,
                function () {
                    if (cc.sys.isBrowser) {
                        // show canvas
                        canvas.style.visibility = '';
                        var div = document.getElementById('GameDiv');
                        if (div) {
                            div.style.backgroundImage = '';
                        }
                    }
                    cc.loader.onProgress = null;

                    // play game
                    // cc.game.resume();

                    syncViewSoon();
                    console.log('Success to load scene: ' + launchScene);
                }
            );
        };

        // jsList
        var jsList = settings.jsList;
        var bundledScript = settings.debug ? 'project.dev.js' : 'project.js';
        if (jsList) {
            jsList.push(bundledScript);
        }
        else {
            jsList = [bundledScript];
        }

        // anysdk scripts
        if (cc.sys.isNative && cc.sys.isMobile) {
            jsList = jsList.concat(['jsb_anysdk.js', 'jsb_anysdk_constants.js']);
        }

        jsList = jsList.map(function (x) { return bust('src/' + x); });

        installLoaderCacheBusting();

        var option = {
            //width: width,
            //height: height,
            id: 'GameCanvas',
            scenes: settings.scenes,
            debugMode: settings.debug ? cc.DebugMode.INFO : cc.DebugMode.ERROR,
            showFPS: settings.debug,
            frameRate: 60,
            jsList: jsList,
            groupList: settings.groupList,
            collisionMatrix: settings.collisionMatrix,
            renderMode: 0
        };

        cc.game.run(option, onStart);
    }

    if (window.document) {
        var splash = document.getElementById('splash');
        splash.style.display = 'block';

        var cocos2d = document.createElement('script');
        cocos2d.async = true;
        cocos2d.src = bust(window._CCSettings.debug ? 'cocos2d-js.js' : 'cocos2d-js-min.js');

        var engineLoaded = function () {
            document.body.removeChild(cocos2d);
            cocos2d.removeEventListener('load', engineLoaded, false);
            boot();
        };
        cocos2d.addEventListener('load', engineLoaded, false);
        document.body.appendChild(cocos2d);
    }
    else if (window.jsb) {
        require('src/settings.js');
        require('src/jsb_polyfill.js');

        boot();
    }

})();
