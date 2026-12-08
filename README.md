# 🛍️ Nexord Digital — Discord Auto-Buy Store Bot

A **premium, single-server** Discord shop bot built with **discord.js v14** for 24/7 VPS deployment.
Instant digital delivery, private ticket checkout, HTML transcripts, deposit wallets, restock alerts — all persisted in local JSON files (zero external databases, zero external APIs besides Discord).

---

## ✨ Features

| Module | What it does |
| --- | --- |
| **🛒 Auto-Buy Store** | `/store` posts a banner with a **BUY PRODUCTS** button → ephemeral Store Directory with stats, category buttons, a 25-per-page select menu and Prev/Next/Home pagination → quantity modal → **UPI / LTC** payment → stock is atomically verified & decremented → private ticket `[NX-0001]-nick-2x-UPI` is created and pinged. |
| **💳 Deposit System** | *Deposit Balance* button → UPI / LTC → private **Deposit** ticket with payment IDs + instructions, pinged user, and an admin **Credit Balance** button that tops up the wallet. |
| **🎫 Tickets & Transcripts** | `/ticket` opens a support ticket. Every ticket has a **Close Ticket** button → HTML transcript (`discord-html-transcripts`) → DM'd to the ticket creator → channel deleted after 5 seconds. |
| **📦 Product Management** | `/product add` (guided 2-step prompts), `/product stock <id> <qty>`, `/product list`, `/product remove <id>` — all with IDs like `P1`, `P2`… |
| **🔔 Restock Alerts** | `/restock set #channel` — every `/product stock` fires an `@here` premium embed (name, +amount, total stock, price, banner). |
| **UPI QR Slots** | `/upi qr set <1-4> <upi_id>` & `/upi qr slot <1-4>` — premium ephemeral display with payment instructions. |
| **✏️ Embed / Announce Builders** | `/embed` & `/announce` — ephemeral panel with buttons for Title, Description, Color, Image, Thumbnail, Footer, Timestamp, Fields, Link-Buttons, `@everyone`/`@here` toggles, **Preview** and **Send**. All inputs via modals with a **10-minute timeout**. |
| **👛 Wallet** | `/wallet balance` • admins: `credit`, `debit`, `set`. |
| **🛡️ Reliability** | Global `unhandledRejection` / `uncaughtException` handlers, per-interaction try/catch, atomic JSON writes (temp-file + rename), login retry loop, graceful `SIGINT`/`SIGTERM` shutdown — **the bot never crashes**. |

All interactive menus (Store, AutoBuy, Deposit, builders) are **ephemeral** — only the clicking user sees them. No channel spam.

---

## 🚀 One-Command Install (VPS)

```bash
git clone <your-repo-url> nexord-restock
cd nexord-restock
npm run setup
```

The setup wizard will:

1. Prompt **Enter your Bot Token:** and **Enter your Guild ID:**
2. Generate a secure `.env` (`TOKEN`, `GUILD_ID`, mode `600`)
3. Run `npm install`
4. Register all `/` commands to your guild (instant — no 1-hour wait)
5. Start the bot

### Discord Developer Portal checklist

- **Bot → Privileged Gateway Intents:** enable **Message Content Intent** (required for `!` prefix commands).
- Invite with scopes `bot applications.commands` and permissions: *Manage Channels, Create Invites, Send Messages, Embed Links, Attach Files, Read History, Mention Everyone*.

---

## 🖥️ Running 24/7 on a VPS

```bash
npm run daemon         # ✅ start in BACKGROUND — terminal stays free
npm run stop           # stop the background bot
npm run restart        # stop + start
tail -f logs/stdout.log  # watch live logs
```

> `npm run daemon` detaches the bot (PID stored in `.bot.pid`), so you can keep
> using your terminal for other commands. `npm run setup` does the same thing
> automatically at the end of installation.
>
// alternative: pm2
> `pm2 start src/index.js --name nexord-digital && pm2 save && pm2 startup`

Other scripts:

```bash
npm run deploy   # re-register slash commands after adding/editing any
npm run check    # offline smoke test (no Discord connection needed)
```

---

## 📁 Project Structure

```
setup.js                     # One-command installer (npm run setup)
package.json
src/
  index.js                   # Entry point: client, intents, global error handlers
  commands/
    Admin/                   # /store /product /restock /upi /embed /announce
    Store/                   # /catalog /deposit /wallet
    Utility/                 # /ping /help /ticket
  events/                    # clientReady, interactionCreate, messageCreate
  handlers/                  # commandHandler, eventHandler
  panels/                    # storePanel, depositPanel, builderPanel (UI logic)
  utils/                     # database, embeds, emojis, constants, transcripts,
                             # ticketManager, restock, deployCommands, logger, autoSetup
  data/                      # products.json, config.json, tickets.json, users.json
  assets/                    # store / nitro / badges / payment / deposit banners
scripts/check.js             # Offline smoke test
logs/                        # bot.log (auto-created, git-ignored)
```

---

## ⌨️ Commands

### Admin (Administrator permission required)

| Command | Description |
| --- | --- |
| `/store` | Post the store banner with **BUY PRODUCTS** |
| `/product add` | Guided prompts: Name, Ticket Nickname, Category, Price INR, Price USD, Stock, Banner URL |
| `/product stock <id> <qty>` | Add stock → automatic `@here` restock alert |
| `/product list` / `/product remove <id>` | Catalogue overview / delete |
| `/restock set <#channel>` | Set the restock alert channel |
| `/upi qr set <slot> <upi_id>` | Save a UPI ID (slots 1–4) |
| `/upi qr slot <slot>` | Display a UPI ID with payment instructions |
| `/embed` · `/announce` | Interactive ephemeral embed builder panels |

### Store

| Command | Description |
| --- | --- |
| `/catalog` | Open the store directory (same as BUY PRODUCTS) |
| `/deposit` | Open the deposit panel (UPI / LTC) |
| `/wallet balance [user]` | Check balance — admins can `credit` / `debit` / `set` |

### Utility

| Command | Description |
| --- | --- |
| `/ticket [reason]` | Open a private support ticket |
| `/ping` · `/help` | Latency / command list |

### Prefix (`!`) aliases

`!help` `!ping` `!store` `!catalog` `!deposit` `!wallet` `!ticket`
`!product <add|stock|list|remove>` `!restock <set|show|clear>` `!upi <set|slot>`

---

## 🎨 Assets

Five premium banners ship in `src/assets/` and are attached automatically via `attachment://`:

| File | Used for |
| --- | --- |
| `store-banner.png` | Main store banner, catalog header |
| `nitro-banner.png` | Nitro products (auto-fallback banner) |
| `badges-banner.png` | Badges products (auto-fallback banner) |
| `payment-terms.png` | Checkout / payment-methods embed |
| `deposit-banner.png` | Deposit panel & deposit tickets |

## 🎭 Custom Emojis

Used across embeds/buttons: `:788278crypto:` `:769396energy:` `:332718rosechat:` `:701367rosegavel:` `:762717roseadmin:` `:914269fevticket:`

---

## 🗄️ Data Storage

Everything lives in `src/data/*.json` — created/repaired automatically on boot:

- **products.json** — catalogue + ID counter
- **config.json** — serial counter (`NX-0001`…), UPI slots, restock channel, ticket category, LTC address, staff role
- **tickets.json** — open ticket/order/deposit metadata
- **users.json** — wallet balances

Writes are **atomic** (`.tmp` + rename), so a power cut can never corrupt your data.

---

## 🎛️ Theme

Premium dark mode with gold accents — `#f1c40f` gold · `#57f287` success · `#ed4245` error.
Every embed footer reads `Nexord Digital • [System Name]`.
