var betSize = 5.0;
var bullsAndBears = [];
var credits = 1000.0;
var drawNode = new cc.DrawNode();
var formatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});
var freq = new Array(26).fill(0);
var hits = [];
var labels = [];
let lineY = [-130,-40,50,140];
let lineXStart = -266;
let lineXEnd = 240;
var outcome;
var reelAnimsDone = 0;
var reelsCount = 5;
var rowsCount = 4;
var stocks;
var stopsCount = 32;
var symbols = [];
var totalLetters = 0;
var values = [];

function shuffleWord (word){
    var shuffledWord = '';
    var charIndex = 0;
    word = word.split('');
    while(word.length > 0){
        charIndex = word.length * Math.random() << 0;
        shuffledWord += word[charIndex];
        word.splice(charIndex,1);
    }
    return shuffledWord;
}

Array.prototype.find = function(regex) {
  var arr = this;
  var matches = arr.filter( function(e) { return regex.test(e); } );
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
    
    var result = [];
    
    var reelContent = "";
    for( var i=0; i<freq.length;i++ ) {
      var fill = Math.round(100*freq[i]/totalLetters);
      reelContent += String.fromCharCode(65+i).repeat(fill);
    //  console.log(String.fromCharCode(65+i)+": "+fill)
    }
    reelContent += " ".repeat(reelContent.length/5);
    reelContent += "?".repeat(reelContent.length/10);
    //console.log("'"+reelContent+"'")

    var result = shuffleWord(reelContent).substring(0,stopsCount).split("");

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
    var result = [];
    var y = -1440;
    for (var i = 0; i <= array.length; i++) {
      var node = new cc.Node();
      node.parent = reel.node;
      node.setPosition(0, y);
      var label = node.addComponent(cc.Label);
      result.push(label);
      this.setStop(label, array[i]);
      y += 90;
    }
    return result;
  },

  setStop: function(label, value) {
    if( value == "?" ) {
      label.enabled = false;
      
      var node = new cc.Node();
      node.parent = label.node;
      var sprite = node.addComponent(cc.Sprite);
      bullsAndBears.push(sprite);
    
      let url = cc.url.raw("resources/wild.png");
      let texture = cc.textureCache.addImage(url);
      sprite.spriteFrame = new cc.SpriteFrame(texture);
      
    }
    else if( value != " ") {
      label.string = value;
      label.enabled = true;
      label.node.color = cc.Color.BLACK;
    } else {
      label.enabled = false;
      
      var node = new cc.Node();
      node.parent = label.node;
      var sprite = node.addComponent(cc.Sprite);
      bullsAndBears.push(sprite);
    
      let name = (Math.floor(Math.random() * 2) == 0) ? "bull" : "bear";
      let url = cc.url.raw("resources/"+name+".png");
      let texture = cc.textureCache.addImage(url);
      sprite.spriteFrame = new cc.SpriteFrame(texture);
    }
  },
  
  determineOutcome: function(values) {

    // grab the visibile rows
    var rows = [];
    for( var i=stopsCount-rowsCount; i<stopsCount; i++ ) {
      var row = ""
      for( var j=0; j<reelsCount; j++ ) {
        row += values[j][i];
      }
      rows.push(row);
    }
    
 //   console.log(rows);
    
    var coordinates = [];
    hits = [];
    for(var i in rows) {
      let rolls = rows[i].trim().split(" ");
      for(var j in rolls ) {
        var roll = rolls[j];
        if( roll.length < 2 ) {
          continue;
        }
        let finds = symbols.find(new RegExp('^'+roll.replace(/\?/g, ".?")+'$'));
        for( var f in finds) {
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
            
    var url = cc.url.raw( 'resources/companylist.json' );
    var that = this;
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
      for( i in symbols ) {
        for( var j in symbols[i] ) {
          let index = symbols[i].charCodeAt(j)-65;
          freq[index]++;
        }
        totalLetters += symbols[i].length;
      }
      
      that.generateReels();
      var reels = [that.reel1, that.reel2, that.reel3, that.reel4, that.reel5];
      for (i = 0; i < reelsCount; i++) {
        labels.push(that.populateReelWithLabels(reels[i], values[i]));
      
        for (var k = rowsCount; k < values[i].length; k++) {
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
    for (var i=0; i<lineY.length; i++ ) {
      drawNode.drawSegment(cc.p(lineXStart,lineY[i]), cc.p(lineXEnd,lineY[i]),1,cc.Color(0,0,0,20));
    }
  },

  lightLine: function(i) {
    drawNode.setDrawColor(new cc.Color(255,0,0,50));
    drawNode.drawSegment(cc.p(lineXStart,lineY[i]+1), cc.p(lineXEnd,lineY[i]+1),3,cc.Color(255,0,0,100));
  },

  tickerScroller: function () {
    var text = this.tickerLabel.string;
//    text = text[text.length - 1] + text.substring(0, text.length - 1);
    var list = text.split("");
    var letter = list.shift(); // Removes the first element of an array
    var add = list.push(letter); //	Adds new elements to the end of an array
 
    this.tickerLabel.string = list.join("");
  },

  startTicker: function(str) {
    let padding = 75 - str.length;
    str = ' '.repeat(padding) + str;
    this.tickerLabel.string = str;
    this.schedule(this.tickerScroller, .1);
  },
  
  spin: function() {
    console.log("spin beginning");
    
    if( hits.length ) {
      hits = [];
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
    
    for (i = 0; i < reelsCount; i++) {
      for (var k = 0; k < values[i].length; k++) {
        this.setStop(labels[i][k], values[i][k]);
      }
    }

    credits -= betSize;
    this.creditsLabel.string = formatter.format(credits);
    this.tickerLabel.string = ""
    this.unschedule(this.tickerScroller);
    
    reelAnimsDone = 0;

    var animCtrl = this.reel1.node.getComponent(cc.Animation);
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

      for (var i = 0; i < reelsCount; i++) {
        for (var j = 0; j < values[i].length - rowsCount; j++) {
          labels[i][j].enabled = false;
        }
      }
      
      if( outcome.hits.length > 0 ) {
        console.log("hits="+outcome.hits.length);
        var results = "";
        for(i in outcome.hits ) {
          let stock = stocks[outcome.hits[i]+1];
          if( results.length ) {
            results += "   "
          }
          let result = stock.FIELD1 + ": " + formatter.format(stock.FIELD3);
          console.log(result);
          results += result;
          credits += parseFloat(stock.FIELD3);
        }
        this.creditsLabel.string = formatter.format(credits);       
         
        this.startTicker("Winner!  " + results);
               
        for(i in outcome.coordinates) {
          let coord = outcome.coordinates[i];
//          console.log(coord);
 
          this.lightLine(coord.row);
 
          let index = stopsCount+parseInt(coord.row)-rowsCount;
          var reel = 0;
          var char = 0;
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
          let coord = outcome.coordinates[i];
          console.log(coord);
          for( j=0; j<reelsCount; j++) {
            let index = stopsCount+parseInt(coord.row)-rowsCount;
            console.log("index:"+index);
            console.log("see "+values[j][index]);
          }
*/
/*
          j = 0;
          var k = 0;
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
