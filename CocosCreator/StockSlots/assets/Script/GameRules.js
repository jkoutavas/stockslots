// Stock Slots game rules: reel strips, pay lines, Bulls and Bears.
// Pure JavaScript with no engine dependencies, so tools/simulate.js runs the
// exact same rules in Node.
//
// The reels show 4 rows x 5 reels. Each row is a pay line. A "word" is a run
// of 2+ adjacent tiles on a line with no blank or Bear in it; if the word
// spells a ticker it pays one share of that stock (the best-paying match when
// wild tiles allow several).
//
//   Wild  stands in for any letter.
//   Bull  stands in for any letter AND doubles the word it is part of
//         (2 Bulls x4, 3 Bulls x8). 3+ Bulls on a line: "Bull Run!" bonus.
//   Bear  never stands in for a letter. Each Bear on a line halves every win
//         on that line, so one Bull and one Bear cancel out.
//         3+ Bears on a line: "Bear Market!" that line pays nothing and costs
//         one extra bet.

const BLANK = ' ';
const WILD = '?';
const BULL = '+';
const BEAR = '-';

// Money. One spin costs BET; a spelled ticker pays one share at its price.
// (The 2017 list was ~3,000 NASDAQ small caps, median price ~$17, on a $5 bet;
// today's well-known names have a median of ~$134, so the bet and bankroll
// were scaled up and tuned with tools/simulate.js to return ~95-98% of bets.)
const BET = 100;
const BANKROLL = 10000;

// Reel strip mix: for every `letters` letter tiles (weighted by how often each
// letter appears in the ticker list) the strip gets this many of each special.
// Counted per 200 letters so the mix can hold half steps (4.5 Bulls per 100).
// Tuned with tools/simulate.js for the ~560-company list: about 26-27% of
// spins spell a ticker (11-12% with real letters only), a Bull Run about every
// 600 spins and a Bear Market about every 80, at ~96-97% return to player.
const STRIP = {
  letters: 200,
  blanks: 23,
  wilds: 4,
  bulls: 9,
  bears: 18,
};

// Bull Run bonus, in bets, by number of Bulls on the line.
const BULL_RUN_BETS = { 3: 10, 4: 25, 5: 100 };
// Bear Market cost, in bets, per crashed line.
const BEAR_MARKET_BETS = 1;

function round2(x) { return Math.round(x * 100) / 100; }

// Index the company list for matching. `companies` items: {symbol, name, price, ...}.
function makeCatalog(companies) {
  const byLength = {};
  const letterCounts = new Array(26).fill(0);
  let letterTotal = 0;
  companies.forEach(function (c) {
    (byLength[c.symbol.length] = byLength[c.symbol.length] || []).push(c);
    for (let i = 0; i < c.symbol.length; i++) {
      letterCounts[c.symbol.charCodeAt(i) - 65]++;
      letterTotal++;
    }
  });
  // Best payer first, so the first fit is the one a word pays.
  Object.keys(byLength).forEach(function (n) {
    byLength[n].sort(function (a, b) { return b.price - a.price || (a.symbol < b.symbol ? -1 : 1); });
  });
  return { companies: companies, byLength: byLength, letterCounts: letterCounts, letterTotal: letterTotal };
}

// The multiset of tiles a reel strip is drawn from.
function stripPool(catalog, mix) {
  mix = mix || STRIP;
  let pool = '';
  for (let i = 0; i < 26; i++) {
    pool += String.fromCharCode(65 + i).repeat(Math.round(mix.letters * catalog.letterCounts[i] / catalog.letterTotal));
  }
  pool += BLANK.repeat(mix.blanks) + WILD.repeat(mix.wilds) + BULL.repeat(mix.bulls) + BEAR.repeat(mix.bears);
  return pool.split('');
}

// A random reel strip of `length` stops (a shuffled draw from the pool).
function generateReel(pool, length, random) {
  random = random || Math.random;
  const a = pool.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a.slice(0, length);
}

function isLetter(ch) { return ch >= 'A' && ch <= 'Z'; }

// The best-paying company a word can spell, or null.
function bestMatch(catalog, word) {
  const list = catalog.byLength[word.length];
  if (!list) return null;
  for (let k = 0; k < list.length; k++) {
    const sym = list[k].symbol;
    let ok = true;
    for (let i = 0; i < word.length && ok; i++) {
      const ch = word[i];
      ok = ch === WILD || ch === BULL || ch === sym[i];
    }
    if (ok) return list[k];
  }
  return null;
}

// Score the visible window. `rows[i]` is pay line i (0 = bottom) as a string
// of one character per reel. Returns every line's words and events plus the
// spin's total (which can be negative after a Bear Market).
function evaluate(catalog, rows, bet) {
  const lines = [];
  let total = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let bulls = 0, bears = 0;
    for (let k = 0; k < row.length; k++) {
      if (row[k] === BULL) bulls++;
      else if (row[k] === BEAR) bears++;
    }
    const line = {
      row: i, text: row, bulls: bulls, bears: bears, words: [],
      bullRun: bulls >= 3, bearMarket: bears >= 3, bonus: 0, penalty: 0, payout: 0,
    };
    // Words: maximal runs without blanks or Bears, 2+ tiles, at least one letter.
    const runs = /[^ -]+/g;
    let m;
    while ((m = runs.exec(row)) !== null) {
      const word = m[0];
      if (word.length < 2 || !/[A-Z]/.test(word)) continue;
      const company = bestMatch(catalog, word);
      if (!company) continue;
      let wordBulls = 0;
      for (let k = 0; k < word.length; k++) if (word[k] === BULL) wordBulls++;
      const exponent = wordBulls - bears;              // each Bull x2, each Bear on the line /2
      const multiplier = Math.pow(2, exponent);
      const payout = line.bearMarket ? 0 : round2(company.price * multiplier);
      line.words.push({
        start: m.index, length: word.length, tiles: word, company: company,
        bulls: wordBulls, bears: bears, multiplier: multiplier, payout: payout,
      });
      line.payout += payout;
    }
    if (line.bullRun) line.bonus = (BULL_RUN_BETS[Math.min(bulls, 5)] || 0) * bet;
    if (line.bearMarket) line.penalty = BEAR_MARKET_BETS * bet;
    line.payout = round2(line.payout + line.bonus - line.penalty);
    total += line.payout;
    lines.push(line);
  }
  return { lines: lines, total: round2(total) };
}

function money(x) {
  const s = Math.abs(x).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (x < 0 ? '\u2212$' : '$') + s;
}

// "x2" / "\u00f72" style label for a word's net multiplier, with its cause.
function multiplierText(word) {
  if (word.bulls === 0 && word.bears === 0) return '';
  const parts = [];
  if (word.bulls) parts.push(word.bulls + ' Bull' + (word.bulls > 1 ? 's' : ''));
  if (word.bears) parts.push(word.bears + ' Bear' + (word.bears > 1 ? 's' : ''));
  const net = word.bulls - word.bears;
  const factor = net === 0 ? '\u00d71' : (net > 0 ? '\u00d7' + Math.pow(2, net) : '\u00f7' + Math.pow(2, -net));
  return factor + ' (' + parts.join(' vs ') + ')';
}

// One-line spin summary for the ticker, e.g.
// "AAPL (Apple) $354.00 x2 (1 Bull) = +$708.00 · BULL RUN! +$50.00 · Total +$758.00"
function summary(result) {
  const parts = [];
  let any = false;
  result.lines.forEach(function (line) {
    line.words.forEach(function (w) {
      any = true;
      let s = w.company.symbol + ' (' + w.company.name + ') ' + money(w.company.price);
      const mt = multiplierText(w);
      if (line.bearMarket) s += ' crashed';
      else if (mt) s += ' ' + mt + ' = +' + money(w.payout);
      parts.push(s);
    });
    if (line.bullRun) { any = true; parts.push('BULL RUN! ' + line.bulls + ' Bulls +' + money(line.bonus)); }
    if (line.bearMarket) { any = true; parts.push('BEAR MARKET! ' + line.bears + ' Bears ' + money(-line.penalty)); }
  });
  if (!any) return '';
  const total = result.total;
  return parts.join('  \u00b7  ') + '  \u00b7  Total ' + (total >= 0 ? '+' : '') + money(total);
}

module.exports = {
  BLANK: BLANK, WILD: WILD, BULL: BULL, BEAR: BEAR, BET: BET, BANKROLL: BANKROLL,
  STRIP: STRIP, BULL_RUN_BETS: BULL_RUN_BETS, BEAR_MARKET_BETS: BEAR_MARKET_BETS,
  makeCatalog: makeCatalog, stripPool: stripPool, generateReel: generateReel,
  bestMatch: bestMatch, evaluate: evaluate, summary: summary, money: money,
  multiplierText: multiplierText, isLetter: isLetter,
};
