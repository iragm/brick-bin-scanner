# BrickLink orders on the bin scanner

This puts your BrickLink store's open orders on the [bin scanner](https://iragm.github.io/brick-bin-scanner/). Each order shows up as a list. Walk your shelves, pick, and press Finish. The order then drops off the list, and it can be set to PACKED on BrickLink.

It runs as a small Cloudflare Worker on your own free Cloudflare account. Your BrickLink keys stay there, never on the phone or with anyone else.

Setup takes about 10 minutes and needs:

- a BrickLink store
- a free [Cloudflare](https://dash.cloudflare.com/sign-up) account
- a free [GitHub](https://github.com/signup) account (Cloudflare keeps its copy of the code there)

## 1. Get your BrickLink keys

1. Open [bricklink.com/v2/api/register_consumer.page](https://www.bricklink.com/v2/api/register_consumer.page) and sign in. Accept the API terms if asked.
2. Under **Access Tokens**, register a new token with **IP Address `0.0.0.0`** and **IP Mask `0.0.0.0`**. Cloudflare doesn't have one fixed address, so the token has to work from any address.
3. Keep the page open. You need four values from it: **Consumer Key**, **Consumer Secret**, and the new token's **Token Value** and **Token Secret**.

Treat these like your store password. With them, anyone can read and change your orders.

## 2. Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/iragm/brick-bin-scanner/tree/main/bricklink-worker)

1. Press the button. Sign in to Cloudflare, and connect GitHub when asked.
2. Paste the four BrickLink values into the boxes with the same names.
3. In **SCANNER_PASSWORD**, make up a long password. You type it on the setup page. The phone gets its own separate key, so the password never goes into a link.
4. Leave everything else as it is and press **Deploy**. It takes a minute or two.

## 3. Connect your phone

1. When the deploy finishes, Cloudflare shows the worker's address, like `https://bricklink-bin-scanner.yourname.workers.dev`. Open it **on your phone**.
2. Enter your scanner password.
3. Check for **✓ Connected to BrickLink**, then tap **Open the scanner** and confirm. Don't share that button's link: it is the key to your orders.

Done. Your orders are under **Data** in the scanner. The first time an order has parts with no bin, the scanner offers to map them.

## Day to day

- New orders show up on their own when you open **Data**, or press the refresh button there.
- **Finish** sends what you picked. The order leaves the list even if parts were missing. The setup page (your worker's address) lists recent picks and any missing parts.
- Picked the wrong order? On the setup page, press **Pick again** under it.
- Started a pick by mistake? The bin icon next to Finish discards it and sends nothing.
- Used and new lots of the same part are shown separately, marked *used* or *new*.
- Lost a phone? **New phone link** on the setup page cuts off the old one.

## Settings

In Cloudflare: **Workers & Pages** › **bricklink-bin-scanner** › **Settings** › **Variables and Secrets**.

| Name | What it does |
|---|---|
| `ORDER_STATUSES` | Which orders to pick. Default `PENDING,UPDATED,PROCESSING,READY,PAID`: everything not yet packed or shipped. |
| `MARK_PACKED` | `yes` sets an order to PACKED on BrickLink when every lot was picked, after checking the order hasn't changed since. Default `no`. Status changes may notify the buyer, depending on your BrickLink settings. |
| `SCANNER_URL` | Where the scanner is. Only change it if you host your own copy. |
| `SCANNER_PASSWORD` | The setup page password. Changing it doesn't disconnect phones; use **New phone link** for that. |

## If something's wrong

The setup page says what BrickLink answered.

| You see | Fix |
|---|---|
| BrickLink refused the keys | Check the four values, with no spaces at the ends. The token must have IP `0.0.0.0` and mask `0.0.0.0`. |
| ... is not set | That value is missing. Add it under Settings › Variables and Secrets, as a secret. |
| BrickLink said no | The account needs a store to use the API. |
| Phone says "Token refused" | The phone link was replaced. Open the setup page on the phone and tap Open the scanner again. |
| Too many tries | Twenty wrong passwords or keys from one place lock it for ten minutes. |
| Phone says "No reply" | Check the phone is online, and the address under Data › Server. |

## Limits

- Each refresh reads up to 18 new or changed orders from BrickLink, so the phone always gets a quick answer. Any more show up on the next refresh. An order BrickLink won't return is skipped and tried again next time.
- BrickLink allows 5,000 API calls a day. A refresh costs one call, plus one per new or changed order.
- Cloudflare copies this code into your GitHub account once, and later changes here don't reach your copy. To update it, delete the worker and deploy again, or pull the changes into your copy on GitHub.

## How it works

`src/index.js` is the whole thing. It signs requests to the [BrickLink API](https://www.bricklink.com/v3/api.page) with your keys, serves the scanner's two calls (see "Connect a server" in the [main README](../README.md)), and keeps finished orders, cached order lines, recent picks and the phone key in Workers KV, one key per order, expiring on their own. The setup page at `/` needs the scanner password.

To run it locally: `npm install`, put the five secrets in `.dev.vars` (see `.dev.vars.example`), then `npx wrangler dev`. `npm test` checks the request signing against reference values.
