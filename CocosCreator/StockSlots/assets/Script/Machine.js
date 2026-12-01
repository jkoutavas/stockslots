const ReelPhysics = require('ReelPhysics');
const SoundFX = require('SoundFX');

let betSize = 5.0;
let credits = 1000.0;
let drawNode = new cc.DrawNode();
let formatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});
let freq = new Array(26).fill(0);
const lineY = [-130,-40,50,140];
const lineXStart = -266;
const lineXEnd = 240;
let outcome;
let reelsCount = 5;
let rowsCount = 4;
let stocks;
let stopsCount = 32;
let symbols = [];
let totalLetters = 0;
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

function isTypingTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
}

function shuffleWord (word){
    let shuffledWord = '';
    let charIndex = 0;
    word = word.split('');
    while(word.length > 0){
        charIndex = word.length * Math.random() << 0;
        shuffledWord += word[charIndex];
        word.splice(charIndex,1);
    }
    return shuffledWord;
}

// Returns the indices of every entry in `list` that matches `regex`.
// (This used to be a global Array.prototype.find override, which clobbered the
// built-in Array#find for the whole page, engine included.)
function findMatchingIndices(list, regex) {
  const indices = [];
  for (let i = 0; i < list.length; i++) {
    if (regex.test(list[i])) {
      indices.push(i);
    }
  }
  return indices;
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

  generateReel: function(rotate) {
    
    let reelContent = "";
    for( let i=0; i<freq.length;i++ ) {
      const fill = Math.round(100*freq[i]/totalLetters);
      reelContent += String.fromCharCode(65+i).repeat(fill);
    //  console.log(String.fromCharCode(65+i)+": "+fill)
    }
    reelContent += " ".repeat(reelContent.length/5);
    reelContent += "?".repeat(reelContent.length/10);
    //console.log("'"+reelContent+"'")

    const result = shuffleWord(reelContent).substring(0,stopsCount).split("");

/*    
    for (let i = 0; i < rotate; i++) {
      result.unshift(result.pop());
    }
*/  
    return result;
  },

  generateReels: function() {
    values = [];
    for (let i = 0; i < reelsCount; i++) {
      values.push(this.generateReel(i));
//      console.log("values "+i+": "+values[i]);
    }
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
    if( value == "?" || value == " " ) {
      // Wilds and bull/bear blanks are pictures, not letters.
      label.enabled = false;
      const name = value == "?" ? "wild" : ((Math.floor(Math.random() * 2) == 0) ? "bull" : "bear");
      const sprite = this.symbolSprite(label);
      sprite.spriteFrame = this.spriteFrame(name);
      sprite.node.active = true;
    } else {
      label.string = value;
      label.enabled = true;
      if (label._symbolSprite) label._symbolSprite.node.active = false;
    }
  },

  determineOutcome: function(values) {

    // grab the visibile rows
    let rows = [];
    for( let i=stopsCount-rowsCount; i<stopsCount; i++ ) {
      let row = ""
      for( let j=0; j<reelsCount; j++ ) {
        row += values[j][i];
      }
      rows.push(row);
    }
    
 //   console.log(rows);
    
    let coordinates = [];
    let hits = [];
    for(let i = 0; i < rows.length; i++) {
      // Words are runs of letters/wilds between bull/bear blanks. Keep each run's
      // starting reel so the win highlight can color exactly those stops.
      const runs = /[^ ]+/g;
      let match;
      while( (match = runs.exec(rows[i])) !== null ) {
        let roll = match[0];
        const start = match.index;
        if( roll.length < 2 ) {
          continue;
        }
        let finds = findMatchingIndices(symbols, new RegExp('^'+roll.replace(/\?/g, ".?")+'$'));
        for( let f in finds) {
          let sym = symbols[finds[f]];
          if( sym.length == roll.length ) {
             hits.push(finds[f]);
             coordinates.push({'row':i,'roll':roll,'start':start})
          }
        }
      }
    }

    return {'hits':hits,'coordinates':coordinates};
  },
  
  // use this for initialization
  onLoad: function() {

    this.ready = false;
    this.spinning = false;
    this.node._sgNode.addChild(drawNode);
    this.renderLines();
    this.setupControls();
            
    const url = cc.url.raw( 'resources/companylist.json' );
    const that = this;
    cc.loader.load( url, function( err, res)
    {
//      console.log( 'load['+ url +'], err['+err+'] result: ' + JSON.stringify( res ) );

      // Row 0 is the CSV header. Keep only A-Z symbols with a real, positive
      // LastSale price: about 30 rows say "n/a", which used to turn credits into $NaN.
      stocks = [];
      for (let i=1; i<res.length; i++) {
        const symbol = String(res[i].FIELD1).trim();
        const price = parseFloat(res[i].FIELD3);
        if (/^[A-Z]+$/.test(symbol) && Number.isFinite(price) && price > 0) {
          stocks.push(res[i]);
          symbols.push(symbol);
        }
      }
//      console.log(symbols)
      
      that.startTicker("Welcome to Stock Slots… give'r a spin!");

      that.betLabel.string = formatter.format(betSize);
      that.creditsLabel.string = formatter.format(credits);

      // calculate letter frequencies
      for( let i in symbols ) {
        for( let j in symbols[i] ) {
          let index = symbols[i].charCodeAt(j)-65;
          freq[index]++;
        }
        totalLetters += symbols[i].length;
      }
      
      that.generateReels();
      const reels = [that.reel1, that.reel2, that.reel3, that.reel4, that.reel5];
      for (let i = 0; i < reelsCount; i++) {
        that.populateReel(reels[i], i);
      }
      that.ready = true;
    });
  },

  // Spin button lock, keyboard shortcuts, audio unlock and the mute toggle.
  setupControls: function() {
    const that = this;
    const buttonNode = cc.find('Canvas/machine/fg/button');
    this.spinButton = buttonNode ? buttonNode.getComponent(cc.Button) : null;

    // Browsers only allow audio after a user gesture; unlock on the first one.
    this._unlock = function() { SoundFX.unlock(); };
    this._onKeyDown = function(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();                 // don't scroll the page
        if (!e.repeat) that.spin();
      } else if ((e.code === 'KeyM' || e.key === 'm' || e.key === 'M') && !e.repeat) {
        SoundFX.toggleMuted();
      }
    };
    ['pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function(type) {
      window.addEventListener(type, that._unlock, true);
    });
    window.addEventListener('keydown', this._onKeyDown, true);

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
      node.on(cc.Node.EventType.TOUCH_END, function() { SoundFX.unlock(); SoundFX.toggleMuted(); });
      node.on(cc.Node.EventType.MOUSE_ENTER, function() {
        node.opacity = 255;
        if (cc.game.canvas) cc.game.canvas.style.cursor = 'pointer';
      });
      node.on(cc.Node.EventType.MOUSE_LEAVE, function() {
        node.opacity = 200;
        if (cc.game.canvas) cc.game.canvas.style.cursor = '';
      });
      this.muteLabel = label;
    }
  },

  onDestroy: function() {
    const that = this;
    ['pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function(type) {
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
        if (!state.locked) { state.locked = true; SoundFX.reelStop(r); }
        this.layoutReel(r, 0, 0);
        this.showOnlyPayRows(r, true);
        continue;
      }
      moving++;
      const m = ReelPhysics.sample(plan, spinClock);
      if (!state.locked && spinClock >= plan.lockAt) {
        state.locked = true;                // the brake bites at the overshoot peak
        SoundFX.reelStop(r);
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
    
  renderLines: function() {
    drawNode.setDrawColor(new cc.Color(0,0,0,20));
    for (let i=0; i<lineY.length; i++ ) {
      drawNode.drawSegment(cc.p(lineXStart,lineY[i]), cc.p(lineXEnd,lineY[i]),1,cc.Color(0,0,0,20));
    }
  },

  lightLine: function(i) {
    drawNode.setDrawColor(new cc.Color(255,0,0,50));
    drawNode.drawSegment(cc.p(lineXStart,lineY[i]+1), cc.p(lineXEnd,lineY[i]+1),3,cc.Color(255,0,0,100));
  },

  tickerScroller: function () {
    const text = this.tickerLabel.string;
//    text = text[text.length - 1] + text.substring(0, text.length - 1);
    let list = text.split("");
    const letter = list.shift(); // Removes the first element of an array
    list.push(letter); //	Adds new elements to the end of an array
 
    this.tickerLabel.string = list.join("");
  },

  startTicker: function(str) {
    const padding = 75 - str.length;
    str = ' '.repeat(padding) + str;
    this.tickerLabel.string = str;
    this.schedule(this.tickerScroller, .1);
  },
  
  spin: function() {
    // One spin at a time: ignore the button, Space, or any other caller until
    // every reel has settled.
    if (!this.ready || this.spinning) {
      return;
    }
    console.log("spin beginning");
    this.setSpinLocked(true);
    SoundFX.unlock();
    SoundFX.spinStart();

    if( outcome != undefined &&  outcome.hits.length ) {
      outcome.hits = [];
      drawNode.clear();
      this.renderLines();
    }
    
    do {
      this.generateReels();
      outcome = this.determineOutcome(values);
     } while( outcome.hits.length > 3 );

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
    this.tickerLabel.string = ""
    this.unschedule(this.tickerScroller);
  },

  // Called once every reel has settled on the outcome rows.
  onSpinCompleted: function() {
    if (!this.spinning) {
      return;
    }
    {
      if( outcome.hits.length > 0 ) {
        console.log("hits="+outcome.hits.length);
        let results = "";
        let won = 0;
        for(let i in outcome.hits ) {
          const stock = stocks[outcome.hits[i]];   // stocks[] lines up with symbols[]
          if( results.length ) {
            results += "   "
          }
          const result = stock.FIELD1 + ": " + formatter.format(stock.FIELD3);
          console.log(result);
          results += result;
          const payout = parseFloat(stock.FIELD3);
          if (Number.isFinite(payout)) {
            credits += payout;
            won += payout;
          }
        }
        this.creditsLabel.string = formatter.format(credits);       
         
        this.startTicker("Winner!  " + results);
        SoundFX.win(SoundFX.tierFor(won, betSize));
               
        for(let i in outcome.coordinates) {
          const coord = outcome.coordinates[i];
//          console.log(coord);
 
          this.lightLine(coord.row);
 
          // The winning word occupies reels start .. start+roll.length-1 on this row.
          for( let reel = coord.start; reel < coord.start + coord.roll.length; reel++ ) {
            this.rowLabel(reel, coord.row).node.color = cc.Color.RED;
          }
/*        
        for(i in outcome.coordinates) {
          const coord = outcome.coordinates[i];
          console.log(coord);
          for( j=0; j<reelsCount; j++) {
            const index = stopsCount+parseInt(coord.row)-rowsCount;
            console.log("index:"+index);
            console.log("see "+values[j][index]);
          }
*/
/*
          let j = 0;
          let k = 0;
          while( j<coord.roll.length ) {
            while( k<reelsCount ) {
              console.log("comparing "+values[k][coord.row]+" to "+coord.roll[j]);
              if( values[k][coord.row] == coord.roll[j] ) {
                console.log("matched "+coord.roll[j]);
                j++;
              }
              k++;
            }
          }
*/
        }
      }
    }
    this.setSpinLocked(false);
  }

});
