# Pocketwise

Web prototype of Pocketwise, a UPI spend tracker. It tests the capture pipeline: parse bank SMS, UPI app
notifications and statement CSVs, filter noise, merge duplicates, categorise, and show a
payday-cycle budget, with Free and Paid tiers.

A browser cannot read SMS or notifications. Paste messages or load the samples to test the logic.
Real capture needs an Android build (NotificationListenerService for UPI apps, SMS for the paid tier).

## Run locally
    npm test                      # 19 parser and logic tests
    npx serve public              # or: python3 -m http.server -d public

## Deploy to Vercel
    npx vercel                    # preview deploy; asks you to log in the first time
    npx vercel --prod             # production deploy

Or push this folder to GitHub and import it at vercel.com/new. `vercel.json` serves `public/`
and the build step runs the tests.

## Files
- `public/core.js`: parser, filters, duplicate merge, categories, budget, tier gating, samples
- `public/app.js`: UI
- `test/core.test.js`: tests
