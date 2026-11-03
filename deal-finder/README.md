# Deal Finder

Hunts Amazon and Facebook Marketplace for deals on a wish list and produces a ranked digest.
Reading pages is plain code (Playwright), never a model looking at screenshots. A model is only used
for actions (via MCP) and as a last resort (vision, extractor repair).

## Setup

```
cd deal-finder && npm install
npx playwright-core install chromium      # or set DEAL_FINDER_CHROMIUM to a Chrome binary
npm run login                             # sign in to Facebook by hand; session is kept in data/profile
cp wishlist.example.json wishlist.json    # edit
npm run digest                            # prints a digest and saves data/digests/<date>.md
```

Schedule it with cron on the machine that holds your logged-in profile, for example
`0 8 * * * cd /path/deal-finder && npm run digest`. (A cloud runner will not have your session.)

## Reader ladder

First rung that returns a payload passing validation wins; every attempt is reported in `attempts`.

1. **network**: Marketplace GraphQL responses and embedded JSON blobs, parsed by searching the JSON tree for listing nodes (survives path changes).
2. **dom**: one in-page script returns raw cards. The script is a cached "recipe" (`data/recipes.json`).
3. **aria**: Playwright accessibility snapshot, parsed as text.
4. **vision**: screenshot to a model. Only if `ANTHROPIC_API_KEY` is set. Results have no per-item link (url is the search page).

Amazon is server-rendered HTML, so its ladder starts at dom. Auto-repair: if dom fails but a lower rung works and an API key is set,
a model rewrites the extractor against a DOM sample, the result must validate, and it is cached (at most one attempt per 24h).

## Scoring

Typical price = median of each distinct listing's latest price over 90 days in our own history (`data/history.json`),
or Keepa `avg90` per ASIN when `KEEPA_API_KEY` is set. The listed was-price is stored for display and **never** used.
Score = % below typical x condition factor x distance factor (when known). Prices over 60% below typical are flagged as possible scams and halved.
Confidence is low until about 8 listings are recorded, so the first days of digests are rough.

## Wish list

`keywords` are the search terms (one search each; if empty, `name` is searched). `exclude` drops titles containing a word.
`maxPrice`, `sources`, `locationSlug` (Marketplace city, e.g. `austin`), `maxDistanceKm` are optional.

## MCP server

```
claude mcp add deal-finder -- node /path/to/deal-finder/src/mcp-server.js
```

Tools: `search_marketplace`, `search_amazon`, `get_listing_details`, `check_price_history`, `run_digest`, plus actor tools
`list_elements` (numbered elements) and `act_on_element` (by id). Clicks on buy/pay/send/message/offer buttons and typing with
`submit` are refused unless `confirm: true`, which Claude must only pass after you approve that exact action. Actions are logged to `data/actions.log`.

## Safety

- Your own logged-in session, a 4-9s random gap before each navigation, stepped scrolling, and a 30-page cap per run (`DEAL_FINDER_*` env vars).
- Facebook's terms restrict automated access. Keep this personal and low volume; use is at your own risk.
- Model-written extractors run inside the page context of your logged-in browser. They are only accepted if their output validates, but review `data/recipes.json` if that worries you.

## Tests

`npm test` (set `DEAL_FINDER_CHROMIUM` if Playwright's browser is not installed). Browser tests run against a local fake Marketplace/Amazon.
Not covered by tests: the live sites, Keepa, and the vision/repair/photo-condition model calls.
