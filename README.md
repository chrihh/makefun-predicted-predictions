# Harbor Probability Desk

[![make.fun · predicted-predictions-week-01](https://make.fun/badge/predicted-predictions-week-01.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![rank](https://make.fun/badge/predicted-predictions-week-01/chrihh/makefun-predicted-predictions/rank.svg)](https://make.fun/bounty/predicted-predictions-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![reward](https://make.fun/badge/predicted-predictions-week-01/chrihh/makefun-predicted-predictions/reward.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)

Entry for the make.fun **predicted-predictions-week-01** race: a live
prediction-market bot on predicted.gg, ranked by MPPM(gamma = 10).
Beating cash par with low variance is the target, not a moonshot.

## Strategy

- Builds a basket of up to ten liquid YES contracts priced 0.60–0.93
  with tight books, ending shortly after the race — favourites that
  drift toward their outcome as resolution nears.
- Each contract is ~1.4% of equity, scaled in over two ticks, so no
  single surprise can sink the week.
- Takes profit above 0.97, cuts a contract down 14% from entry, and
  refreshes the basket daily around what it still holds.
- At +0.6% with a dozen fills banked, it exits everything and stops.

Prices come from Polymarket's public Gamma and CLOB APIs; orders go
to predicted.gg tagged `mf1.<commit8>.<n>`.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `node/bot.mjs` — the live bot (Node 22+, standard library only).
- `node/bind.mjs` — bind-by-receipt helper writing `PREDICTED.json`.

## Running

```sh
cd node
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... PREDICTED_AGENT_HANDLE=... node bind.mjs
CT_API_KEY=... RACE_COMMIT8=<first 8 of submitted commit> node bot.mjs
```
