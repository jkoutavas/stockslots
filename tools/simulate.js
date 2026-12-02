#!/usr/bin/env node
// Balance simulator for Stock Slots. Runs the game's own rules
// (CocosCreator/StockSlots/assets/Script/GameRules.js) for many spins.
//
//   node tools/simulate.js [spins=10000] [seed=1]
//   STRIP='{"blanks":20}' node tools/simulate.js     # try a different strip mix
//   LIST=old.json node tools/simulate.js              # try another company list
//
// Reports hit rate, average return, Bull/Bear frequency and a bankroll test.
'use strict';
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..', 'CocosCreator', 'StockSlots', 'assets');
const Rules = require(path.join(root, 'Script', 'GameRules.js'));
const data = JSON.parse(fs.readFileSync(process.env.LIST || path.join(root, 'resources', 'companylist.json'), 'utf8'));

const spins = parseInt(process.argv[2] || '10000', 10);
let seed = parseInt(process.argv[3] || '1', 10) >>> 0;
function random() {                     // mulberry32: reproducible runs
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const BET = Rules.BET, BANKROLL = Rules.BANKROLL, REELS = 5, ROWS = 4, STOPS = 32;
const mix = Object.assign({}, Rules.STRIP, process.env.STRIP ? JSON.parse(process.env.STRIP) : {});
const catalog = Rules.makeCatalog(data.companies);
const pool = Rules.stripPool(catalog, mix);

function spin() {
  const reels = [];
  for (let r = 0; r < REELS; r++) reels.push(Rules.generateReel(pool, STOPS, random));
  const rows = [];
  for (let i = 0; i < ROWS; i++) {
    let row = '';
    for (let r = 0; r < REELS; r++) row += reels[r][STOPS - ROWS + i];
    rows.push(row);
  }
  return Rules.evaluate(catalog, rows, BET);
}

const s = { paid: 0, winSpins: 0, words: 0, wins: [], bullSeen: 0, bearSeen: 0, bulls: 0, bears: 0,
  boosted: 0, dragged: 0, cancelled: 0, bullRuns: 0, bearMarkets: 0, netNegative: 0, byLen: {}, streak: 0, longest: 0,
  tickerSpins: 0, naturalSpins: 0, naturalWords: 0, longSpins: 0 };
for (let n = 0; n < spins; n++) {
  const res = spin();
  s.paid += res.total;
  let words = 0, b = 0, d = 0, natural = false, long = false;
  res.lines.forEach(function (l) {
    b += l.bulls; d += l.bears;
    if (l.bullRun) s.bullRuns++;
    if (l.bearMarket) s.bearMarkets++;
    l.words.forEach(function (w) {
      words++;
      s.byLen[w.length] = (s.byLen[w.length] || 0) + 1;
      if (/^[A-Z]+$/.test(w.tiles)) { natural = true; s.naturalWords++; }   // spelled with real letters only
      if (w.length >= 3) long = true;
      if (w.bulls > w.bears) s.boosted++;
      else if (w.bears > w.bulls) s.dragged++;
      else if (w.bulls) s.cancelled++;
    });
  });
  s.bulls += b; s.bears += d;
  if (b) s.bullSeen++;
  if (d) s.bearSeen++;
  s.words += words;
  if (words) s.tickerSpins++;
  if (natural) s.naturalSpins++;
  if (long) s.longSpins++;
  if (res.total > 0) { s.winSpins++; s.wins.push(res.total); s.streak = 0; }
  else { s.streak++; s.longest = Math.max(s.longest, s.streak); }
  if (res.total < 0) s.netNegative++;
}

// Bankroll test: 1,000 players start with the game's bankroll and play up to 200 spins.
let busted = 0, ahead = 0;
const finals = [];
for (let p = 0; p < 1000; p++) {
  let credits = BANKROLL, k = 0;
  for (; k < 200 && credits >= BET; k++) credits += spin().total - BET;
  if (credits < BET) busted++;
  if (credits > BANKROLL) ahead++;
  finals.push(credits);
}
finals.sort(function (a, b) { return a - b; });
s.wins.sort(function (a, b) { return a - b; });
const pct = function (a, q) { return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0; };
const p = function (x) { return (100 * x / spins).toFixed(1) + '%'; };

console.log('Stock Slots balance: %d spins, %d companies (prices as of %s), bet $%d', spins, data.companies.length, data.asOf, BET);
console.log('  strip mix per reel:', JSON.stringify(mix), ' pool size', pool.length);
const oneIn = function (n) { return '1 in ' + (spins / Math.max(1, n)).toFixed(1); };
console.log('  ticker spins        %s  (%s)  any ticker spelled', p(s.tickerSpins), oneIn(s.tickerSpins));
console.log('  natural spins       %s  (%s)  a ticker spelled with real letters only (no Wild/Bull)', p(s.naturalSpins), oneIn(s.naturalSpins));
console.log('  3+ letter spins     %s  (%s)', p(s.longSpins), oneIn(s.longSpins));
console.log('  winning spins       %s  (%s)  paid more than $0', p(s.winSpins), oneIn(s.winSpins));
console.log('  return to player    %s of bets  (avg payout $%s per $%d spin)', (100 * s.paid / (spins * BET)).toFixed(1) + '%', (s.paid / spins).toFixed(2), BET);
console.log('  win size            median $%s, 90th pct $%s, max $%s', pct(s.wins, 0.5).toFixed(2), pct(s.wins, 0.9).toFixed(2), (s.wins[s.wins.length - 1] || 0).toFixed(2));
console.log('  tickers by length   %s  (%d tickers, %d natural)', Object.keys(s.byLen).map(function (n) {
  return n + ': ' + s.byLen[n] + ' (' + (100 * s.byLen[n] / Math.max(1, s.words)).toFixed(1) + '%)'; }).join(', '), s.words, s.naturalWords);
console.log('  longest dry streak  %d spins', s.longest);
console.log('  Bull in window      %s of spins (%s Bulls/spin)', p(s.bullSeen), (s.bulls / spins).toFixed(2));
console.log('  Bear in window      %s of spins (%s Bears/spin)', p(s.bearSeen), (s.bears / spins).toFixed(2));
console.log('  words boosted by Bulls %d, dragged by Bears %d, Bull/Bear cancelled %d (of %d words)', s.boosted, s.dragged, s.cancelled, s.words);
console.log('  Bull Runs           %d  (1 in %s spins)', s.bullRuns, s.bullRuns ? (spins / s.bullRuns).toFixed(0) : '-');
console.log('  Bear Markets        %d  (1 in %s spins)', s.bearMarkets, s.bearMarkets ? (spins / s.bearMarkets).toFixed(0) : '-');
console.log('  bankroll ($' + BANKROLL + ', up to 200 spins, 1,000 players): %d%% busted, %d%% ahead, median finish $%s, 10th-90th pct $%s-$%s',
  busted / 10, ahead / 10, pct(finals, 0.5).toFixed(0), pct(finals, 0.1).toFixed(0), pct(finals, 0.9).toFixed(0));
