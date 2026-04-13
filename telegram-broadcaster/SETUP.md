# Telegram Userbot Broadcaster — Setup Guide (Railway Edition)

## What you need

| Item | Where to get it |
|---|---|
| Telegram API ID + Hash | [my.telegram.org](https://my.telegram.org) → API development tools |
| Admin Bot Token | [@BotFather](https://t.me/BotFather) → /newbot |
| Your Telegram User ID | Message [@userinfobot](https://t.me/userinfobot) |
| MongoDB Atlas URI | [cloud.mongodb.com](https://cloud.mongodb.com) → free M0 cluster |
| Railway account | [railway.com](https://railway.com) → free tier |

---

## Step 1 — MongoDB Atlas (free database)

1. Go to [cloud.mongodb.com](https://cloud.mongodb.com) → **Create free cluster (M0)**
2. **Database Access** → Add a new user with `readWriteAnyDatabase` role
3. **Network Access** → Add IP `0.0.0.0/0` (allow all — needed for Railway)
4. **Connect** → Drivers → copy the connection string:
   ```
   mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/broadcaster?retryWrites=true&w=majority
   ```

---

## Step 2 — Telegram API credentials

1. Go to [my.telegram.org](https://my.telegram.org) and log in
2. Click **API development tools**
3. Create an app (any name) → copy **api_id** and **api_hash**

---

## Step 3 — Admin Bot

1. Message [@BotFather](https://t.me/BotFather) → `/newbot`
2. Follow prompts → copy the **bot token**

---

## Step 4 — Deploy to Railway

### Option A — GitHub (recommended)

1. Push the `telegram-broadcaster/` folder to a GitHub repo
2. [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub repo**
3. Select your repo → Railway auto-detects Node.js via `railway.toml`

### Option B — Railway CLI

```bash
npm install -g @railway/cli
cd telegram-broadcaster
railway login
railway init
railway up
```

---

## Step 5 — Set Environment Variables on Railway

In your Railway project → **Variables** tab, add:

| Variable | Value |
|---|---|
| `TELEGRAM_API_ID` | Your api_id number |
| `TELEGRAM_API_HASH` | Your api_hash string |
| `ADMIN_BOT_TOKEN` | Your bot token |
| `ADMIN_IDS` | Your Telegram user ID |
| `MONGODB_URI` | Your Atlas connection string |
| `AUTO_START` | `false` |
| `LOG_LEVEL` | `info` |

> `PORT` is automatically set by Railway — do **not** add it manually.

---

## Step 6 — Add Telegram Accounts (no terminal needed!)

Once deployed, open your Admin Bot and send:

```
/add_account
```

The bot will guide you step by step:
1. It asks for the phone number → you send `+251911234567`
2. Telegram sends the account an OTP → you forward the code to the bot
3. If 2FA is enabled → you send the password (or /skip)
4. ✅ Account is added live — no restart needed!

Repeat for each account you want to add.

---

## Step 7 — Configure and Start

```
/scan              → find Ethiopian groups across all accounts
/list_pending      → review found groups
/approve <id>      → approve groups for broadcasting
/set_message       → set your broadcast text + inline buttons
/start_broadcast   → begin sending!
/stats             → monitor performance
```

---

## Bot Command Reference

| Command | Description |
|---|---|
| `/add_account` | **Add a Telegram account via phone number + OTP** |
| `/remove_account <index>` | Remove an account |
| `/accounts` | List all accounts and their status |
| `/start_broadcast` | Start the broadcast loop |
| `/stop_broadcast` | Stop the broadcast loop |
| `/scan` | Scan for Ethiopian groups |
| `/list_pending` | Groups awaiting approval |
| `/approve <group_id>` | Approve a pending group |
| `/add_group <link>` | Manually add a group |
| `/set_message` | Update broadcast text & buttons |
| `/stats` | Real-time stats |
| `/start` | Show help |

---

## Spintax in messages

```
{Hello|Hi|Selam} {everyone|friends}! Check out {our new|the latest} offer.
```

Each send picks random branches — every message is unique.

---

## Inline Buttons JSON

When the bot asks for buttons, send:

```json
[
  {"text": "🌐 Visit Website", "url": "https://yoursite.com"},
  {"text": "📢 Join Channel",  "url": "https://t.me/yourchannel"}
]
```

---

## Health Check

Railway monitors your app at `/` on the assigned port.
The response looks like:

```json
{
  "status": "ok",
  "broadcaster": "running",
  "accounts": 2,
  "timestamp": "2026-04-13T10:00:00.000Z"
}
```
