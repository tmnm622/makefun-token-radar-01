[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/tmnm622/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/tmnm622/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar: a token launch radar for make.fun's token-radar-01

A program plus the static dashboard it writes. The program reads the sealed DefiLlama snapshot
(758 protocols, fetched 2026-11-14), works out which protocols still record no token and are not
a wrapped, staked, bridged or exchange product of one that trades, ranks them by what a launch
would be worth, and hands each one a farm plan with costs and times. On this snapshot the board
holds 198 rows: all 40 watchlist protocols and 158 early protocols below the watchlist's $50M
floor. Another 144 pre-token records are set aside as products, and 416 token-bearing protocols
are never ranked.

## The value model (radar-2)

The multiple is calibrated from the snapshot, not asserted. For each of the 133 live, non-CEX
protocols with a recorded market cap, the program computes market cap per dollar of TVL. A
category's base multiple is the median of its live peers, shrunk toward the global median
(0.1857 on this snapshot) by the peer count with weight 6, and clamped to [0.04, 1.20], while a category with a single wild peer is pulled
most of the way back to the global figure (Dexs land at x0.2871). Then:

    implied = round( TVL x category multiple
                     x (1 + clamp(7d change, -60, 120) / 100 x 0.6)
                     x (0.6 + min(age in days, 1095) / 1095 x 0.4) )

Age is the time since DefiLlama first tracked the protocol — how long it has run with no
token. A protocol with no listed date is scored at the board's own median age. No protocol
name is special-cased anywhere; one function scores every row, and the dashboard prints the
calibration (each category's multiple and peer count) beside the board, with the full
arithmetic repeated on every protocol's detail view.

The product tests are the watchlist's own, applied to the whole snapshot at any size: a name
ending in a version marker, a whole word wrapped, staked or staking, an exchange name at the
front, or a category of Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked
BTC or CEX keeps a protocol off the board. The board says a protocol records no token, never
that it has none.

## Farm plans

Each row carries a seven-to-eight-step plan generated from the protocol's own record, not a
template with the name swapped in. The category picks the two working actions (a lending
market gets a supply and a borrow-and-resupply leg; a curator gets two vaults; a DEX gets
swap volume plus an LP position), the first chain prices the gas ($9 a transaction on
Ethereum, about $1 elsewhere), the TVL sizes the capital ($50 to $500 across five tiers), a
second chain earns a bridging step, and the age sets the hold (30 to 60 days). Every step
states its cost and its time.

## The dashboard

`dashboard/` is a static page (index.html, app.css, app.js, about 31 KB of source in all) that
renders with no network from the `data.js` the program writes beside it — the same rows
board.json carries, farm plans included, so the page and the board cannot disagree. It has a
search box, category, chain, tier and minimum-TVL filters, six sortable columns, a detail
drawer per protocol with the model's arithmetic and the farm plan, and a strip of the largest
live-token protocols, shown with their market caps so the separation between "already
trading" and "still to come" is visible rather than asserted.

## Running it

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

Node 22, standard library only. The program writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and `dossier.json` (built with `vendor/makefun-board.ts`) into the output
directory, and refuses to write a board the gate would refuse. Two runs write the same bytes.

The screenshots in `screenshots/` are renders of this dashboard on this snapshot's data: the
board, the detail drawer for the top-ranked protocol, and the board filtered to one category.
