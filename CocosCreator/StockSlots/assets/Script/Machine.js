let betSize = 5.0;
let bullsAndBears = [];
let credits = 1000.0;
let drawNode = new cc.DrawNode();
let formatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});
let freq = new Array(26).fill(0);
let labels = [];
const lineY = [-130,-40,50,140];
const lineXStart = -266;
const lineXEnd = 240;
let outcome;
let reelAnimsDone = 0;
let reelsCount = 5;
let rowsCount = 4;
let stocks;
let stopsCount = 32;
let symbols = [];
let totalLetters = 0;
let values = [];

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

Array.prototype.find = function(regex) {
  const arr = this;
  const matches = arr.filter( function(e) { return regex.test(e); } );
  return matches.map(function(e) { return arr.indexOf(e); } );
};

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
    for (i = 0; i < rotate; i++) {
      result.unshift(result.pop());
    }
*/  
    return result;
  },

  generateReels: function() {
    values = [];
    for (i = 0; i < reelsCount; i++) {
      values.push(this.generateReel(i));
//      console.log("values "+i+": "+values[i]);
    }
  },
  
  populateReelWithLabels: function(reel, array) {
    let result = [];
    let y = -1440;
    for (let i = 0; i <= array.length; i++) {
      let node = new cc.Node();
      node.parent = reel.node;
      node.setPosition(0, y);
      let label = node.addComponent(cc.Label);
      result.push(label);
      this.setStop(label, array[i]);
      y += 90;
    }
    return result;
  },

  setStop: function(label, value) {
    if( value == "?" ) {
      label.enabled = false;
      
      let node = new cc.Node();
      node.parent = label.node;
      let sprite = node.addComponent(cc.Sprite);
      bullsAndBears.push(sprite);
    
      const url = cc.url.raw("resources/wild.png");
      const texture = cc.textureCache.addImage(url);
      sprite.spriteFrame = new cc.SpriteFrame(texture);
      
    }
    else if( value != " ") {
      label.string = value;
      label.enabled = true;
      label.node.color = cc.Color.BLACK;
    } else {
      label.enabled = false;
      
      let node = new cc.Node();
      node.parent = label.node;
      let sprite = node.addComponent(cc.Sprite);
      bullsAndBears.push(sprite);
    
      const name = (Math.floor(Math.random() * 2) == 0) ? "bull" : "bear";
      const url = cc.url.raw("resources/"+name+".png");
      const texture = cc.textureCache.addImage(url);
      sprite.spriteFrame = new cc.SpriteFrame(texture);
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
    for(let i in rows) {
      const rolls = rows[i].trim().split(" ");
      for(let j in rolls ) {
        let roll = rolls[j];
        if( roll.length < 2 ) {
          continue;
        }
        let finds = symbols.find(new RegExp('^'+roll.replace(/\?/g, ".?")+'$'));
        for( let f in finds) {
          let sym = symbols[finds[f]];
          if( sym.length == roll.length ) {
             hits.push(finds[f]);
             coordinates.push({'row':i,'roll':roll})
          }
        }
      }
    }

    return {'hits':hits,'coordinates':coordinates};
  },
  
  // use this for initialization
  onLoad: function() {

    this.node._sgNode.addChild(drawNode);
    this.renderLines();
            
    const url = cc.url.raw( 'resources/companylist.json' );
    const that = this;
    cc.loader.load( url, function( err, res)
    {
//      console.log( 'load['+ url +'], err['+err+'] result: ' + JSON.stringify( res ) );

      stocks = res;
      for (i=1; i<res.length; i++) {
        symbols.push(stocks[i].FIELD1.trim());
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
        labels.push(that.populateReelWithLabels(reels[i], values[i]));
      
        for (let k = rowsCount; k < values[i].length; k++) {
          labels[i][k].enabled = false;
        }
      }      
    });
  },

  // called every frame, uncomment this function to activate update callback
  // update: function (dt) {

  // },
    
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
    console.log("spin beginning");
    
    if( outcome != undefined &&  outcome.hits.length ) {
      outcome.hits = [];
      drawNode.clear();
      this.renderLines();
    }
    
    do {
      this.generateReels();
      outcome = this.determineOutcome(values);
     } while( outcome.hits.length > 3 );

    for( i=0; i<bullsAndBears.length; i++) {
      bullsAndBears[i].node.removeFromParent(true);
    }
    bullsAndBears = [];
    
    for (let i = 0; i < reelsCount; i++) {
      for (let k = 0; k < values[i].length; k++) {
        this.setStop(labels[i][k], values[i][k]);
      }
    }

    credits -= betSize;
    this.creditsLabel.string = formatter.format(credits);
    this.tickerLabel.string = ""
    this.unschedule(this.tickerScroller);
    
    reelAnimsDone = 0;

    let animCtrl = this.reel1.node.getComponent(cc.Animation);
    animCtrl.play("Reel", .04);

    animCtrl = this.reel2.node.getComponent(cc.Animation);
    animCtrl.play("Reel", 0.03);

    animCtrl = this.reel3.node.getComponent(cc.Animation);
    animCtrl.play("Reel", 0.02);

    animCtrl = this.reel4.node.getComponent(cc.Animation);
    animCtrl.play("Reel", 0.01);

    animCtrl = this.reel5.node.getComponent(cc.Animation);
    animCtrl.play("Reel");
  },

  onSpinCompleted: function(num) {
    reelAnimsDone++;
    if (reelAnimsDone == reelsCount) {
//      console.log('onSpinCompleted: param1[%s]', num);

      for (let i = 0; i < reelsCount; i++) {
        for (let j = 0; j < values[i].length - rowsCount; j++) {
          labels[i][j].enabled = false;
        }
      }
      
      if( outcome.hits.length > 0 ) {
        console.log("hits="+outcome.hits.length);
        let results = "";
        for(let i in outcome.hits ) {
          const stock = stocks[outcome.hits[i]+1];
          if( results.length ) {
            results += "   "
          }
          const result = stock.FIELD1 + ": " + formatter.format(stock.FIELD3);
          console.log(result);
          results += result;
          credits += parseFloat(stock.FIELD3);
        }
        this.creditsLabel.string = formatter.format(credits);       
         
        this.startTicker("Winner!  " + results);
               
        for(let i in outcome.coordinates) {
          const coord = outcome.coordinates[i];
//          console.log(coord);
 
          this.lightLine(coord.row);
 
          const index = stopsCount+parseInt(coord.row)-rowsCount;
          let reel = 0;
          let char = 0;
          while( reel < reelsCount ) {
            if( values[reel][index] == coord.roll[char] ) {
//              console.log( values[reel][index]+" matches "+coord.roll[char]);
              labels[reel][index].node.color = cc.Color.RED;
              char++;
            }
            reel++;
          };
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
  }

});
