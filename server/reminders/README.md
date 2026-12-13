# Reminder service

The app is a static page on GitHub Pages, so it can't wake itself up to check
whether you've trained. Phones only deliver that kind of alert as **Web Push**,
sent by a server. This folder is that server: a free Cloudflare Worker.

How it works:

1. In the app (Settings → Reminders → Turn on) your phone subscribes to push and
   sends the worker your plan for the next 4 weeks, which days are done, your
   reminder time and time zone. It re-sends whenever you log or change something.
2. Every 15 minutes the worker checks: is it past your reminder time, is a
   session planned today, and is it still not done? If so it sends **one** push.
   Rest days and finished days stay quiet.
3. The push carries no text; the app's service worker writes the message
   ("Upper · Pull isn't done yet…") from the plan it saved on your phone.

What's stored: a random device id, the push endpoint URL, your time zone and
reminder time, session names by date, and done dates. Nothing else. Records
expire 45 days after the app last synced. Turning reminders off deletes it.

## Set up (about 10 minutes, free)

You need Node.js and a free Cloudflare account.

```sh
cd server/reminders

# 1. Keys for signing pushes
node gen-vapid.mjs
#    → put VAPID_PUBLIC_KEY in wrangler.toml
#    → keep VAPID_PRIVATE_KEY for step 4 (never commit it)

# 2. Log in to Cloudflare
npx wrangler login

# 3. Storage
npx wrangler kv namespace create REMINDERS
#    → paste the id into wrangler.toml

#    Also set VAPID_SUBJECT in wrangler.toml to a mailto: or https: URL you
#    control (push services use it to contact you about problems).

# 4. The private key, as a secret
npx wrangler secret put VAPID_PRIVATE_KEY

# 5. Deploy
npx wrangler deploy
#    → prints https://speck-reminders.<your-subdomain>.workers.dev
```

Then put that URL in `js/config.js` (`reminderServer: "https://…workers.dev"`),
commit, and the Reminders section in Settings turns on.

## On iPhone

Web Push works on iOS 16.4+ **only for the Home Screen app**: open the site in
Safari, Share → Add to Home Screen, open it from the icon, then Settings →
Reminders → Turn on and allow notifications. "Send a test notification" checks
the whole chain.

## Tests

```sh
node test.mjs
```

Runs the worker against an in-memory store and a fake push endpoint: signing,
the reminder rules (planned / done / time window / once a day), expired
subscriptions, turning off.
