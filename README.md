# English Coach — Telegram Mini App (front end)

Static front end of a personal English-practice Telegram bot. It has no data and no secrets: it is opened from
the bot's menu button and talks to the bot's own API, whose address the bot passes in the URL. Every request
carries Telegram's signed `initData`, which the bot verifies.
