#!/usr/bin/env python3
"""
Refresh the share prices in Stock Slots' company list.

The list lives in CocosCreator/StockSlots/assets/resources/companylist.json:

  {"asOf": "2026-12-01", "source": "...", "companies": [
     {"symbol": "AAPL", "name": "Apple", "sector": "Technology", "price": 354.0}, ...]}

`name` is the short, friendly name the game shows; edit it by hand. This script
only updates `price` (the payout for spelling that ticker) and `asOf`, using
Yahoo Finance's public chart endpoint. Tickers that no longer trade (no quote,
or no trade in the last 10 days) are reported and dropped.

Usage (from the repo root):
  python3 tools/refresh_companylist.py              # refresh prices in place
  python3 tools/refresh_companylist.py --dry-run    # show changes only
  python3 tools/refresh_companylist.py --seed list.tsv
      # rebuild from a tab-separated file of: SYMBOL<TAB>Name<TAB>Sector

Only the Python 3 standard library is needed.
"""
import argparse
import concurrent.futures
import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = os.path.join(REPO, 'CocosCreator', 'StockSlots', 'assets', 'resources', 'companylist.json')
CHART = 'https://query1.finance.yahoo.com/v8/finance/chart/{}?range=5d&interval=1d'
MAX_AGE_DAYS = 10
MAX_PRICE = 1000.0   # keep payouts sane: one share of a $5,000 stock is no slot prize
SYMBOL = re.compile(r'^[A-Z]{2,5}$')   # the reels spell 2-5 letter words


def quote(symbol):
    req = urllib.request.Request(CHART.format(symbol), headers={'User-Agent': 'Mozilla/5.0 (stockslots refresh)'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                meta = json.load(r)['chart']['result'][0]['meta']
            return {'price': meta.get('regularMarketPrice'), 'time': meta.get('regularMarketTime'),
                    'type': meta.get('instrumentType'), 'longName': meta.get('longName') or meta.get('shortName')}
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(1 + attempt)
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, TypeError, ValueError):
            time.sleep(1 + attempt)
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--seed', help='rebuild from SYMBOL<TAB>Name<TAB>Sector lines')
    args = ap.parse_args()

    if args.seed:
        companies = []
        with open(args.seed, encoding='utf-8') as f:
            for line in f:
                if line.strip() and not line.startswith('#'):
                    sym, name, sector = [p.strip() for p in line.rstrip('\n').split('\t')]
                    companies.append({'symbol': sym, 'name': name, 'sector': sector, 'price': None})
    else:
        with open(LIST, encoding='utf-8') as f:
            companies = json.load(f)['companies']

    now = time.time()
    keep, dropped = [], []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        quotes = list(pool.map(lambda c: quote(c['symbol']), companies))
    for c, q in zip(companies, quotes):
        why = None
        if not SYMBOL.match(c['symbol']):
            why = 'not a 2-5 letter ticker'
        elif not q or not q['price']:
            why = 'no quote'
        elif q['type'] != 'EQUITY':
            why = 'not an equity (%s)' % q['type']
        elif now - (q['time'] or 0) > MAX_AGE_DAYS * 86400:
            why = 'no trade since %s' % datetime.date.fromtimestamp(q['time'] or 0)
        elif q['price'] > MAX_PRICE:
            why = 'price %.2f is over the %.0f cap' % (q['price'], MAX_PRICE)
        if why:
            dropped.append((c['symbol'], c['name'], why))
            continue
        old = c.get('price')
        c['price'] = round(float(q['price']), 2)
        keep.append(c)
        if args.dry_run or args.seed:
            print('%-6s %-28s %10s -> %9.2f   (%s)' % (c['symbol'], c['name'][:28],
                  '%.2f' % old if old else '-', c['price'], q['longName']))

    for sym, name, why in dropped:
        print('dropped %-6s %-28s %s' % (sym, name, why), file=sys.stderr)
    keep.sort(key=lambda c: c['symbol'])
    out = {'asOf': datetime.date.today().isoformat(),
           'source': 'Yahoo Finance last price; refresh with tools/refresh_companylist.py',
           'companies': keep}
    print('%d companies kept, %d dropped' % (len(keep), len(dropped)), file=sys.stderr)
    if args.dry_run:
        return
    with open(LIST, 'w', encoding='utf-8') as f:
        f.write('{\n  "asOf": %s,\n  "source": %s,\n  "companies": [\n' % (json.dumps(out['asOf']), json.dumps(out['source'])))
        f.write(',\n'.join('    ' + json.dumps(c, ensure_ascii=False) for c in keep))
        f.write('\n  ]\n}\n')
    print('wrote %s' % os.path.relpath(LIST, REPO), file=sys.stderr)


if __name__ == '__main__':
    main()
