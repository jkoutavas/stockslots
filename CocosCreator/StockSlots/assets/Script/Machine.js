const GameRules = require('GameRules');
const ReelPhysics = require('ReelPhysics');
const SoundFX = require('SoundFX');

let betSize = GameRules.BET;
let credits = GameRules.BANKROLL;
let drawNode = new cc.DrawNode();
let formatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});
let wholeDollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const lineY = [-130,-40,50,140];
const lineXStart = -266;
const lineXEnd = 240;
let outcome = null;     // GameRules.evaluate() result for the current spin
let reelsCount = 5;
let rowsCount = 4;
let catalog = null;     // GameRules.makeCatalog() of companylist.json
let pool = null;        // tiles a reel strip is drawn from
let stopsCount = 32;
let values = [];

// Each reel is a ring of `stopsCount` label nodes over an endless strip. Strip
// stop s sits at y = lineY[0] + tileHeight * s - position, so stop `base` is on
// the bottom pay line when the reel is at rest. A label that scrolls off the
// bottom (hidden behind the fg frame) is recycled to the top with the next
// stop's symbol, which is how the strip never runs out and how the winning
// symbols are placed exactly where the reel will stop.
const tileHeight = 90;
const ringSpan = tileHeight * stopsCount;
const ringLow = lineY[0] - tileHeight * (stopsCount / 2);
const fillerCount = stopsCount - rowsCount;   // values[r][0..27] are filler symbols
let reelStates = [];
let spriteFrames = {};
let spinClock = 0;
let spinPlan = null;

function mod(n, m) { return ((n % m) + m) % m; }

// Tiles drawn as pictures instead of letters. A blank (' ') is an empty tile.
const PICTURES = { '?': 'wild', '+': 'bull', '-': 'bear' };

const TICKER_CHARS = 75;   // characters fed to the ticker window (clipped to TICKER_WIDTH)
const TICKER_WIDTH = 596;  // px inside the ticker frame

// Phones and tablets have no hover, so the hint says "tap" there.
const TOUCH_UI = (function() {
  try {
    if (cc.sys.isMobile) return true;
    return !!(window.matchMedia && window.matchMedia('(hover: none)').matches &&
              (navigator.maxTouchPoints > 0 || 'ontouchstart' in window));
  } catch (e) { return false; }
})();
const IDLE_HINT = 'Bull = wild x2  \u00b7  Bear = /2 on its line  \u00b7  ' +
  (TOUCH_UI ? 'tap a tile for details' : 'hover a tile for details');

// Smallest on-screen (CSS px) text size for the info line and the sound toggle
// when the cabinet is scaled down on a phone.
const MIN_INFO_PX = 9;
const MIN_TOGGLE_PX = 8;
const INFO_WIDTH = 620;   // design px the info line may use before it shrinks

// When the visible view is narrower than this (design px), the page is framing
// the cabinet alone (portrait phones: a square frame shows 640 of the 960x640
// design): hide the Vegas backdrop and center the cabinet. 16:9 shows ~1138.
const CABINET_ONLY_BELOW = 800;

// '2026-12-01' -> 'Dec 1, 2026' (local calendar date, no time zone shift).
function formatAsOf(asOf) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(asOf || '');
  if (!m) return asOf || '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1];
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
}


cc.Class({
  extends: cc.Component,

  properties: {
    reel1: {
      default: null,
      type: cc.Sprite,
      serializable: true,
      visible: true,
      readonly: true,
    },
    reel2: {
      default: null,
      type: cc.Sprite,
      serializable: true,
      visible: true,
      readonly: true,
    },
    reel3: {
      default: null,
      type: cc.Sprite,
      serializable: true,
      visible: true,
      readonly: true,
    },
    reel4: {
      default: null,
      type: cc.Sprite,
      serializable: true,
      visible: true,
      readonly: true,
    },
    reel5: {
      default: null,
      type: cc.Sprite,
      serializable: true,
      visible: true,
      readonly: true,
    },
    betLabel: {
      default: null,
      type: cc.Label,
      serializable: true,
      visible: true,
      readonly: true,
    },
    creditsLabel: {
      default: null,
      type: cc.Label,
      serializable: true,
      visible: true,
      readonly: true,
    },
    tickerLabel: {
      default: null,
      type: cc.Label,
      serializable: true,
      visible: true,
      readonly: true,
    },
  },

  generateReels: function() {
    values = [];
    for (let i = 0; i < reelsCount; i++) {
      values.push(GameRules.generateReel(pool, stopsCount));
    }
  },

  // The four pay lines (0 = bottom) the current spin lands on, one character per reel.
  visibleRows: function() {
    const rows = [];
    for (let row = 0; row < rowsCount; row++) {
      let text = '';
      for (let r = 0; r < reelsCount; r++) text += values[r][stopsCount - rowsCount + row];
      rows.push(text);
    }
    return rows;
  },
  
  // Build reel r's ring of labels. The reel node itself stays put; the labels move.
  populateReel: function(reel, r) {
    reel.node.y = 0;
    const state = { node: reel.node, entries: [], base: 0, target: 0 };
    reelStates[r] = state;
    for (let k = 0; k < stopsCount; k++) {
      const node = new cc.Node();
      node.parent = reel.node;
      const label = node.addComponent(cc.Label);
      const entry = { label: label, stop: k - stopsCount / 2 };
      state.entries.push(entry);
      this.setStop(label, this.symbolForStop(r, entry.stop));
    }
    this.layoutReel(r, 0, 0);
    this.showOnlyPayRows(r, true);
  },

  // At rest only the four pay-line rows are shown: the window is a little taller
  // than four stops, so tall pictures just outside it would otherwise peek in.
  showOnlyPayRows: function(r, onlyRows) {
    const state = reelStates[r];
    for (let k = 0; k < state.entries.length; k++) {
      const row = state.entries[k].stop - state.base;
      state.entries[k].label.node.active = !onlyRows || (row >= 0 && row < rowsCount);
    }
  },

  // The symbol strip stop `stop` shows on reel r for the current spin: the
  // outcome's four rows where the reel will land, filler everywhere else.
  symbolForStop: function(r, stop) {
    const state = reelStates[r];
    const row = stop - state.target;
    if (row >= 0 && row < rowsCount) {
      return values[r][stopsCount - rowsCount + row];
    }
    return values[r][mod(stop, fillerCount)];
  },

  // Place reel r's labels for a strip offset (px past its resting stop).
  layoutReel: function(r, offset, velocity) {
    const state = reelStates[r];
    const position = state.base * tileHeight + offset;
    const stretch = 1 + 0.12 * Math.min(1, Math.abs(velocity) / ReelPhysics.DEFAULTS.cruiseSpeed);
    for (let k = 0; k < state.entries.length; k++) {
      const entry = state.entries[k];
      let y = lineY[0] + tileHeight * entry.stop - position;
      while (y < ringLow) {                 // fell off the bottom: recycle to the top
        entry.stop += stopsCount;
        y += ringSpan;
        this.setStop(entry.label, this.symbolForStop(r, entry.stop));
      }
      while (y >= ringLow + ringSpan) {     // reverse motion (wind-up, bounce)
        entry.stop -= stopsCount;
        y -= ringSpan;
        this.setStop(entry.label, this.symbolForStop(r, entry.stop));
      }
      entry.label.node.y = y;
      entry.label.node.scaleY = stretch;
    }
  },

  // Label currently showing pay-line row `row` (0 = bottom) on reel r.
  rowLabel: function(r, row) {
    const state = reelStates[r];
    for (let k = 0; k < state.entries.length; k++) {
      if (state.entries[k].stop === state.base + row) return state.entries[k].label;
    }
    return null;
  },

  symbolSprite: function(label) {
    if (!label._symbolSprite) {
      const node = new cc.Node();
      node.parent = label.node;
      label._symbolSprite = node.addComponent(cc.Sprite);
    }
    return label._symbolSprite;
  },

  spriteFrame: function(name) {
    if (!spriteFrames[name]) {
      const texture = cc.textureCache.addImage(cc.url.raw("resources/" + name + ".png"));
      spriteFrames[name] = new cc.SpriteFrame(texture);
    }
    return spriteFrames[name];
  },

  setStop: function(label, value) {
    // Clear any red win highlight left on this stop by the previous spin.
    label.node.color = cc.Color.BLACK;
    const picture = PICTURES[value];
    if (picture) {
      label.enabled = false;
      const sprite = this.symbolSprite(label);
      sprite.spriteFrame = this.spriteFrame(picture);
      sprite.node.active = true;
    } else if (value === GameRules.BLANK) {
      label.enabled = false;
      if (label._symbolSprite) label._symbolSprite.node.active = false;
    } else {
      label.string = value;
      label.enabled = true;
      if (label._symbolSprite) label._symbolSprite.node.active = false;
    }
  },
  
  // use this for initialization
  onLoad: function() {

    this.ready = false;
    this.spinning = false;
    this.node._sgNode.addChild(drawNode);
    this.renderLines();
    this.setupControls();
    this.setupInfo();
            
    this.loadCompanies(0);
  },

  // companylist.json -> catalog + reel pool. A stale cached copy (the 2017
  // file was a bare array of {FIELD1, ...}) or a failed load would otherwise
  // leave zero letters and reels of only blanks/wilds/Bulls/Bears, so check
  // it, retry once bypassing the cache, and fail loudly instead.
  loadCompanies: function(attempt) {
    const that = this;
    const url = cc.url.raw('resources/companylist.json');
    const request = attempt === 0 ? url : { url: url + '?reload=' + Date.now(), type: 'json' };
    cc.loader.load(request, function(err, res) {
      const problem = err ? 'failed to load (' + (err.message || err.errorMessage || err) + ')'
        : Array.isArray(res) ? 'is the old 2017 format (a bare array), probably a stale cached copy'
        : !res || !Array.isArray(res.companies) ? 'has no "companies" list'
        : null;
      // {asOf, companies: [{symbol, name, sector, price}]}, from
      // tools/refresh_companylist.py. Keep only 2-5 letter symbols with a real price.
      const companies = problem ? [] : res.companies.filter(function(c) {
        return c && /^[A-Z]{2,5}$/.test(c.symbol) && Number.isFinite(c.price) && c.price > 0;
      });
      const nextCatalog = companies.length ? GameRules.makeCatalog(companies) : null;
      const nextPool = nextCatalog ? GameRules.stripPool(nextCatalog) : null;
      const letters = nextPool ? nextPool.filter(function(ch) { return /^[A-Z]$/.test(ch); }).length : 0;
      if (problem || !letters) {
        const why = 'Stock Slots: companylist.json ' + (problem || 'has no usable companies') + '.';
        if (attempt === 0) {
          console.warn(why + ' Retrying without the browser cache.');
          that.loadCompanies(1);
          return;
        }
        console.error(why + ' Not starting the reels; reload the page to try again.');
        that.startTicker('Could not load the stock list. Reload the page to try again.');
        that.setInfo('Could not load the stock list. Reload the page to try again.');
        return;
      }

      catalog = nextCatalog;
      pool = nextPool;
      that.asOf = res.asOf;

      that.startTicker("Welcome to Stock Slots… give'r a spin!");
      that.betLabel.string = wholeDollars.format(betSize);
      that.setupTicker();
      that.creditsLabel.string = formatter.format(credits);
      that.setInfo(IDLE_HINT);

      that.generateReels();
      const reels = [that.reel1, that.reel2, that.reel3, that.reel4, that.reel5];
      for (let i = 0; i < reelsCount; i++) {
        that.populateReel(reels[i], i);
      }
      that.ready = true;
    });
  },

  // For diagnosing from the console: cc.find('Canvas/machine').getComponent('Machine').reelStats()
  reelStats: function() {
    const letters = pool ? pool.filter(function(ch) { return /^[A-Z]$/.test(ch); }).length : 0;
    return { companies: catalog ? catalog.companies.length : 0, pool: pool ? pool.length : 0, letters: letters, asOf: this.asOf };
  },

  // Spin button lock, keyboard shortcuts, audio unlock and the mute toggle.
  setupControls: function() {
    const that = this;
    const buttonNode = cc.find('Canvas/machine/fg/button');
    this.spinButton = buttonNode ? buttonNode.getComponent(cc.Button) : null;

    // Browsers only allow audio after a user gesture; unlock on the first one.
    this._unlock = function() { SoundFX.unlock(); };
    this._onKeyDown = function(e) {
      if (that.aboutOpen) {
        // The About popover is up: Escape closes it; nothing reaches the game.
        if (e.key === 'Escape' || e.key === 'Esc') {
          e.preventDefault();
          that.closeAbout();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === '?' && !e.repeat) {
        e.preventDefault();
        that.openAbout();
      } else if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();                 // don't scroll the page
        if (!e.repeat) that.spin();
      } else if ((e.code === 'KeyM' || e.key === 'm' || e.key === 'M') && !e.repeat) {
        SoundFX.toggleMuted();
      }
    };
    ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown'].forEach(function(type) {
      window.addEventListener(type, that._unlock, true);
    });
    window.addEventListener('keydown', this._onKeyDown, true);
    this.setupAbout();

    // Small "Sound on/off" toggle under the version label.
    const fg = cc.find('Canvas/machine/fg');
    if (fg) {
      const node = new cc.Node('muteToggle');
      node.parent = fg;
      node.setAnchorPoint(1, 0.5);
      node.setPosition(292, 262);
      node.color = cc.Color.WHITE;
      node.opacity = 200;
      const label = node.addComponent(cc.Label);
      label.fontSize = 12;
      label.lineHeight = 14;
      label.horizontalAlign = cc.Label.HorizontalAlign.RIGHT;
      const show = function(muted) { label.string = muted ? 'Sound off (M)' : 'Sound on (M)'; };
      show(SoundFX.isMuted());
      SoundFX.onMuteChange(show);
      // The label is small; give fingers a bigger invisible pad around it.
      const pad = new cc.Node('muteHitPad');
      pad.parent = fg;
      pad.setAnchorPoint(1, 0.5);
      pad.setPosition(300, 262);
      pad.setContentSize(150, 40);
      pad.on(cc.Node.EventType.TOUCH_END, function() { SoundFX.unlock(); SoundFX.toggleMuted(); });
      pad.on(cc.Node.EventType.MOUSE_ENTER, function() {
        node.opacity = 255;
        if (cc.game.canvas) cc.game.canvas.style.cursor = 'pointer';
      });
      pad.on(cc.Node.EventType.MOUSE_LEAVE, function() {
        node.opacity = 200;
        if (cc.game.canvas) cc.game.canvas.style.cursor = '';
      });
      this.muteLabel = label;
      this.muteHitPad = pad;

      // "About" under the Sound toggle opens the About popover (index.html).
      const about = new cc.Node('aboutToggle');
      about.parent = fg;
      about.setAnchorPoint(1, 0.5);
      about.setPosition(292, 228);
      about.color = cc.Color.WHITE;
      about.opacity = 200;
      const aboutLabel = about.addComponent(cc.Label);
      aboutLabel.fontSize = 12;
      aboutLabel.lineHeight = 14;
      aboutLabel.horizontalAlign = cc.Label.HorizontalAlign.RIGHT;
      aboutLabel.string = TOUCH_UI ? 'About' : 'About (?)';
      // Tap pad between the Sound pad (242-282) and the reel window (top ~200).
      const aboutPad = new cc.Node('aboutHitPad');
      aboutPad.parent = fg;
      aboutPad.setAnchorPoint(1, 0.5);
      aboutPad.setPosition(300, 221);
      aboutPad.setContentSize(150, 40);
      aboutPad.on(cc.Node.EventType.TOUCH_END, function() { SoundFX.unlock(); that.openAbout(); });
      aboutPad.on(cc.Node.EventType.MOUSE_ENTER, function() {
        about.opacity = 255;
        if (cc.game.canvas) cc.game.canvas.style.cursor = 'pointer';
      });
      aboutPad.on(cc.Node.EventType.MOUSE_LEAVE, function() {
        about.opacity = 200;
        if (cc.game.canvas) cc.game.canvas.style.cursor = '';
      });
      this.aboutLabel = aboutLabel;
      this.aboutHitPad = aboutPad;
    }
  },

  onDestroy: function() {
    const that = this;
    ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown'].forEach(function(type) {
      window.removeEventListener(type, that._unlock, true);
    });
    window.removeEventListener('keydown', this._onKeyDown, true);
  },

  setSpinLocked: function(locked) {
    this.spinning = locked;
    if (this.spinButton) {
      this.spinButton.interactable = !locked;
      this.spinButton.node.opacity = locked ? 110 : 255;
    }
  },

  // Drives the reels while a spin is running.
  update: function(dt) {
    // Re-frame and re-fit the small text when the page is resized or the phone is rotated.
    const frame = cc.view.getFrameSize();
    if (frame.width !== this._fitW || frame.height !== this._fitH) {
      this.onViewResize();
    }
    if (!this.spinning || !spinPlan) return;
    spinClock += dt;
    let moving = 0;
    for (let r = 0; r < reelsCount; r++) {
      const state = reelStates[r];
      const plan = spinPlan.plans[r];
      if (state.done) continue;
      if (spinClock >= plan.settleAt) {
        // Rest exactly on the target stop: no cumulative drift, spin after spin.
        state.base = state.target;
        state.done = true;
        if (!state.locked) this.lockReel(r);
        this.layoutReel(r, 0, 0);
        this.showOnlyPayRows(r, true);
        continue;
      }
      moving++;
      const m = ReelPhysics.sample(plan, spinClock);
      if (!state.locked && spinClock >= plan.lockAt) {
        this.lockReel(r);                   // the brake bites at the overshoot peak
      }
      const passed = Math.floor(m.offset / tileHeight);
      if (passed !== state.lastPassed && m.phase !== 'settle') SoundFX.tick(r);
      state.lastPassed = passed;
      this.layoutReel(r, m.offset, m.velocity);
    }
    if (moving !== this.reelsMoving) {
      this.reelsMoving = moving;
      SoundFX.setSpinning(moving, reelsCount);
    }
    if (moving === 0) {
      spinPlan = null;
      this.onSpinCompleted();
    }
  },
    
  // A reel's brake bites: clunk, plus a Bull or Bear cue if one landed in view.
  lockReel: function(r) {
    reelStates[r].locked = true;
    SoundFX.reelStop(r);
    const column = values[r].slice(stopsCount - rowsCount);
    if (column.indexOf(GameRules.BULL) >= 0) SoundFX.bullLand(r);
    if (column.indexOf(GameRules.BEAR) >= 0) SoundFX.bearLand(r);
  },

  renderLines: function() {
    drawNode.setDrawColor(new cc.Color(0,0,0,20));
    for (let i=0; i<lineY.length; i++ ) {
      drawNode.drawSegment(cc.p(lineXStart,lineY[i]), cc.p(lineXEnd,lineY[i]),1,cc.Color(0,0,0,20));
    }
  },

  lightLine: function(i, color) {
    color = color || cc.color(255, 0, 0, 100);
    drawNode.drawSegment(cc.p(lineXStart,lineY[i]+1), cc.p(lineXEnd,lineY[i]+1),3,color);
  },

  // Outline the tiles from reel `first` to `last` on pay line `row`.
  boxCells: function(row, first, last, color, width) {
    const reels = this.reelNodes();
    const x0 = reels[first].x - 48, x1 = reels[last].x + 48;
    const y0 = lineY[row] - 43, y1 = lineY[row] + 43;
    drawNode.drawRect(cc.p(x0, y0), cc.p(x1, y1), cc.color(0, 0, 0, 0), width || 3, color);
  },

  reelNodes: function() {
    return [this.reel1.node, this.reel2.node, this.reel3.node, this.reel4.node, this.reel5.node];
  },

  // Win highlights: red letters and a box per paying word (green when Bulls
  // boosted it, orange when Bears dragged it), Bull/Bear tiles that mattered
  // boxed in their colors, gold line for a Bull Run, dark red for a Bear Market.
  highlight: function(result) {
    const GREEN = cc.color(40, 190, 70, 255), ORANGE = cc.color(235, 130, 20, 255);
    const RED = cc.color(220, 30, 30, 255), GOLD = cc.color(255, 200, 0, 170), CRASH = cc.color(120, 0, 0, 170);
    const that = this;
    result.lines.forEach(function(line) {
      if (line.bullRun) that.lightLine(line.row, GOLD);
      else if (line.bearMarket) that.lightLine(line.row, CRASH);
      else if (line.words.length) that.lightLine(line.row);
      line.words.forEach(function(w) {
        for (let r = w.start; r < w.start + w.length; r++) {
          const label = that.rowLabel(r, line.row);
          if (label) label.node.color = cc.Color.RED;
        }
        const color = line.bearMarket ? CRASH : (w.multiplier > 1 ? GREEN : (w.multiplier < 1 ? ORANGE : RED));
        that.boxCells(line.row, w.start, w.start + w.length - 1, color, 3);
      });
      const bearsMatter = line.bearMarket || line.words.length > 0;
      for (let r = 0; r < line.text.length; r++) {
        const ch = line.text[r];
        if (ch === GameRules.BULL && (line.bullRun || that.wordAt(line, r))) that.boxCells(line.row, r, r, line.bullRun ? GOLD : GREEN, 2);
        if (ch === GameRules.BEAR && bearsMatter) that.boxCells(line.row, r, r, line.bearMarket ? CRASH : ORANGE, 2);
      }
    });
  },

  wordAt: function(line, r) {
    for (let k = 0; k < line.words.length; k++) {
      const w = line.words[k];
      if (r >= w.start && r < w.start + w.length) return w;
    }
    return null;
  },

  // ---- info line and hover/tap details ------------------------------------------

  setupInfo: function() {
    const fg = cc.find('Canvas/machine/fg');
    if (fg) {
      const node = new cc.Node('infoLabel');
      node.parent = fg;
      node.setPosition(-5, -204);
      node.color = cc.Color.WHITE;
      const label = node.addComponent(cc.Label);
      label.fontSize = 13;
      label.lineHeight = 16;
      label.horizontalAlign = cc.Label.HorizontalAlign.CENTER;
      this.infoLabel = label;
    }
    this.onViewResize();

    // Invisible hit area over the reel window: hover (or tap) a resting tile.
    const reels = this.reelNodes();
    const hit = new cc.Node('tileHitArea');
    hit.parent = this.node;
    hit.setContentSize(reels[4].x - reels[0].x + 100, tileHeight * rowsCount);
    hit.setPosition((reels[0].x + reels[4].x) / 2, (lineY[0] + lineY[rowsCount - 1]) / 2);
    const that = this;
    const show = function(event) {
      const info = that.describeCell(that.cellAt(event.getLocation()));
      that.setInfo(info ? info.text : IDLE_HINT);
      if (cc.game.canvas) cc.game.canvas.style.cursor = info && info.company ? 'help' : '';
    };
    hit.on(cc.Node.EventType.MOUSE_MOVE, show);
    hit.on(cc.Node.EventType.TOUCH_END, show);
    hit.on(cc.Node.EventType.MOUSE_LEAVE, function() {
      that.setInfo(that.spinning ? '' : IDLE_HINT);
      if (cc.game.canvas) cc.game.canvas.style.cursor = '';
    });
    this.hitArea = hit;
  },

  onViewResize: function() {
    const frame = cc.view.getFrameSize();
    this._fitW = frame.width;
    this._fitH = frame.height;
    this.applyFraming();
    this.fitTextToScreen();
  },

  // Portrait phones get a square frame: show the cabinet alone, centered, with
  // the Vegas backdrop hidden. Everything except the backdrop (the machine and
  // the scene's hidden 2017 scroll view) moves together, so the layout inside
  // the cabinet, its hit areas and the payline drawing are unchanged.
  applyFraming: function() {
    const canvas = this.node.parent;
    const bg = canvas && canvas.getChildByName('bg');
    const fg = this.node.getChildByName('fg');
    if (!canvas || !fg) return;
    if (!this._homeX) {
      this._homeX = {};
      canvas.children.forEach(function(child) { this._homeX[child.uuid] = child.x; }, this);
    }
    const cabinetOnly = cc.view.getVisibleSize().width < CABINET_ONLY_BELOW;
    // Shift that puts the cabinet (fg) at the center of the Canvas.
    const shift = cabinetOnly ? -(this._homeX[this.node.uuid] + fg.x) : 0;
    const homeX = this._homeX;
    canvas.children.forEach(function(child) {
      if (child !== bg && homeX[child.uuid] !== undefined) child.x = homeX[child.uuid] + shift;
    });
    if (bg) bg.active = !cabinetOnly;
    this.cabinetOnly = cabinetOnly;
  },

  // ---- About popover (#aboutModal in index.html) --------------------------------

  setupAbout: function() {
    const modal = document.getElementById('aboutModal');
    if (!modal) return;
    const that = this;
    this.aboutModal = modal;
    this.aboutOpen = false;
    // Close on x, or a tap/click on the dimmed backdrop outside the card.
    modal.addEventListener('click', function(e) {
      if (e.target === modal || (e.target.closest && e.target.closest('[data-about-close]'))) that.closeAbout();
    });
  },

  openAbout: function() {
    const modal = this.aboutModal;
    if (!modal || this.aboutOpen) return;
    // Fill in the live facts so the copy never drifts: version (scene label),
    // ticker count and price date (companylist.json), bet (GameRules).
    const version = cc.find('Canvas/machine/fg/versionLabel');
    const fill = function(key, text) {
      const el = modal.querySelector('[data-about="' + key + '"]');
      if (el && text) el.textContent = text;
    };
    fill('version', version && version.getComponent(cc.Label) ? version.getComponent(cc.Label).string : '');
    fill('count', catalog ? String(catalog.companies.length) : '');
    fill('bet', wholeDollars.format(betSize));
    fill('asOf', formatAsOf(this.asOf));
    this._aboutReturnFocus = document.activeElement;
    modal.hidden = false;
    this.aboutOpen = true;
    if (cc.game.canvas) cc.game.canvas.style.cursor = '';
    const close = modal.querySelector('[data-about-close]');
    if (close && close.focus) close.focus();
    const body = modal.querySelector('.about-body');
    if (body) body.scrollTop = 0;
  },

  closeAbout: function() {
    if (!this.aboutModal || !this.aboutOpen) return;
    this.aboutModal.hidden = true;
    this.aboutOpen = false;
    const back = this._aboutReturnFocus;
    if (back && back.focus && back !== document.body) back.focus();
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  },

  // Keep the info line and the sound toggle legible when the cabinet is scaled
  // down (phones). Desktop sizes stay 13/12 px; long lines shrink to fit.
  fitTextToScreen: function() {
    const design = cc.view.getDesignResolutionSize();
    const frame = cc.view.getFrameSize();
    const scale = design.height > 0 && frame.height > 0 ? frame.height / design.height : 1;
    const clamp = function(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    if (this.infoLabel) {
      const size = clamp(Math.ceil(MIN_INFO_PX / scale), 13, 24);
      const label = this.infoLabel;
      label.fontSize = size;
      label.lineHeight = Math.round(size * 1.25);
      if (size > 13) {
        label.enableWrapText = false;
        label.overflow = cc.Label.Overflow.SHRINK;
        label.node.setContentSize(INFO_WIDTH, label.lineHeight);
      } else {
        label.overflow = cc.Label.Overflow.NONE;
      }
    }
    const toggleSize = clamp(Math.ceil(MIN_TOGGLE_PX / scale), 12, 20);
    [this.muteLabel, this.aboutLabel].forEach(function(label) {
      if (!label) return;
      label.fontSize = toggleSize;
      label.lineHeight = toggleSize + 2;
    });
  },

  setInfo: function(text) {
    if (this.infoLabel) this.infoLabel.string = text || '';
  },

  // World point -> {reel, row} on the window, or null.
  cellAt: function(location) {
    const p = this.node.convertToNodeSpaceAR(location);
    const reels = this.reelNodes();
    for (let r = 0; r < reelsCount; r++) {
      if (Math.abs(p.x - reels[r].x) <= 50) {
        const row = Math.floor((p.y - (lineY[0] - tileHeight / 2)) / tileHeight);
        if (row >= 0 && row < rowsCount) return { reel: r, row: row };
      }
    }
    return null;
  },

  // What a resting tile means this spin: its company if it is part of a
  // paying ticker, or the rule for a Wild, Bull or Bear.
  describeCell: function(cell) {
    if (!cell || this.spinning || !this.ready || !values.length) return null;
    const ch = values[cell.reel][stopsCount - rowsCount + cell.row];
    const line = outcome && outcome.lines[cell.row];
    const w = line && this.wordAt(line, cell.reel);
    if (w) {
      const c = w.company;
      let text = c.symbol + '  \u00b7  ' + c.name + (c.sector ? '  \u00b7  ' + c.sector : '') + '  \u00b7  ' + GameRules.money(c.price);
      if (line.bearMarket) text += '  \u00b7  crashed in the Bear Market';
      else if (w.multiplier !== 1) text += '  ' + GameRules.multiplierText(w) + ' = ' + GameRules.money(w.payout);
      return { text: text, company: c };
    }
    if (ch === GameRules.WILD) return { text: 'Wild: stands in for any letter' };
    if (ch === GameRules.BULL) return { text: 'Bull: a wild that doubles its ticker (x2 each)  \u00b7  3+ on a line = Bull Run!' };
    if (ch === GameRules.BEAR) return { text: 'Bear: halves every win on its line (/2 each)  \u00b7  3+ on a line = Bear Market!' };
    return null;
  },

  // Clip the ticker to its frame (about 600px across) so any message fits.
  setupTicker: function () {
    const label = this.tickerLabel;
    label.overflow = cc.Label.Overflow.CLAMP;
    label.enableWrapText = false;
    label.horizontalAlign = cc.Label.HorizontalAlign.LEFT;
    label.node.width = TICKER_WIDTH / label.node.scaleX;
    label.node.height = label.lineHeight || 20;
  },

  // The ticker is a fixed-width window scrolling through the full message,
  // so long results never spill out of the ticker frame.
  tickerScroller: function () {
    const text = this.tickerText || '';
    if (!text.length) return;
    this.tickerPos = (this.tickerPos + 1) % text.length;
    this.tickerLabel.string = this.tickerWindow();
  },

  tickerWindow: function () {
    const text = this.tickerText;
    const doubled = text + text;
    return doubled.substr(this.tickerPos, Math.min(TICKER_CHARS, text.length));
  },

  startTicker: function(str) {
    this.unschedule(this.tickerScroller);
    // Pad short messages to the window so they scroll in from the right;
    // leave a gap between repeats of long ones.
    this.tickerText = ' '.repeat(Math.max(8, TICKER_CHARS - str.length)) + str;
    this.tickerPos = 0;
    this.tickerLabel.string = this.tickerWindow();
    this.schedule(this.tickerScroller, .1);
  },

  spin: function() {
    // One spin at a time: ignore the button, Space, or any other caller until
    // every reel has settled.
    if (!this.ready || this.spinning || this.aboutOpen) {
      return;
    }
    if (credits < betSize) {
      this.startTicker('Out of credits! Reload the page for a fresh ' + formatter.format(GameRules.BANKROLL) + ' bankroll.');
      return;
    }
    console.log("spin beginning");
    this.setSpinLocked(true);
    SoundFX.unlock();
    SoundFX.spinStart();

    drawNode.clear();
    this.renderLines();
    this.setInfo('');

    // Every spin is an honest draw: the rows the reels land on decide the result.
    this.generateReels();
    outcome = GameRules.evaluate(catalog, this.visibleRows(), betSize);

    spinPlan = ReelPhysics.planSpin(reelsCount);
    spinClock = 0;
    this.reelsMoving = reelsCount;
    for (let r = 0; r < reelsCount; r++) {
      const state = reelStates[r];
      state.target = state.base + spinPlan.plans[r].stops;
      state.done = false;
      state.locked = false;
      state.lastPassed = 0;
      this.showOnlyPayRows(r, false);
      // Keep the symbols in view (the last result) and refill everything that
      // is hidden behind the frame for this spin, outcome rows included.
      for (let k = 0; k < state.entries.length; k++) {
        const entry = state.entries[k];
        if (entry.stop >= state.base - 1 && entry.stop <= state.base + rowsCount) {
          entry.label.node.color = cc.Color.BLACK;
        } else {
          this.setStop(entry.label, this.symbolForStop(r, entry.stop));
        }
      }
    }

    credits -= betSize;
    this.creditsLabel.string = formatter.format(credits);
    this.unschedule(this.tickerScroller);
    this.tickerText = '';
    this.tickerLabel.string = "";
  },

  // Called once every reel has settled on the outcome rows.
  onSpinCompleted: function() {
    if (!this.spinning) {
      return;
    }
    const result = outcome;
    credits = Math.round((credits + result.total) * 100) / 100;
    this.creditsLabel.string = formatter.format(credits);
    this.highlight(result);

    const text = GameRules.summary(result);
    if (text) this.startTicker((result.total > 0 ? 'Winner!  ' : (result.total < 0 ? 'Ouch!  ' : '')) + text);

    let won = 0, boosted = false, dragged = false, bullRun = false, bearMarket = false;
    result.lines.forEach(function(line) {
      if (line.payout > 0) won += line.payout;
      bullRun = bullRun || line.bullRun;
      bearMarket = bearMarket || line.bearMarket;
      line.words.forEach(function(w) {
        if (!line.bearMarket && w.multiplier > 1) boosted = true;
        if (!line.bearMarket && w.multiplier < 1) dragged = true;
      });
    });
    if (won > 0) SoundFX.win(SoundFX.tierFor(won, betSize));
    if (bullRun) SoundFX.bullRun();
    else if (boosted) SoundFX.bullBoost();
    if (bearMarket) SoundFX.bearMarket();
    else if (dragged) SoundFX.bearDrag();
    console.log('spin result', JSON.stringify(this.visibleRows()), result.total);
    this.setSpinLocked(false);
    this.setInfo(IDLE_HINT);
  }

});
