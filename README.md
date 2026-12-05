# Pocketwise

Pocketwise, a UPI spend tracker. The web app handles the capture pipeline: parse bank SMS, UPI app
notifications and statement CSVs, filter noise, merge duplicates, categorise, and show a
payday-cycle budget, with Free and Paid tiers.

A browser cannot read SMS or notifications. Paste messages or load the samples to test the logic.
Real capture needs an Android build (NotificationListenerService for UPI apps, SMS for the paid tier).

## Run locally
    npm test                      # parser and logic tests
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

## Android app
`android/` is a small Java app that opens the Pocketwise web app and adds automatic capture:
- `PaymentListener`: reads payment notifications from UPI apps only (Google Pay, PhonePe, Paytm, BHIM and similar).
- `SmsReceiver`: reads new SMS from bank sender IDs only (Plus).
- `Store`: keeps captured messages on the phone until the app reads them.

GitHub Actions builds it on every push to `android/` and publishes the APK at
https://github.com/DevMekle/Pocketwise/releases/download/android-latest/pocketwise.apk

The signing key in `android/app/pocketwise-test.jks` is for test builds only. Use a private key before publishing on Google Play.

## Payments (Razorpay)
Set these environment variables in Vercel (Project → Settings → Environment Variables), then redeploy:
- `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from the Razorpay dashboard (use test keys first)
- optional `PLUS_PRICE_PAISE` (default 49900 = ₹499) and `LICENSE_SECRET`

Plus is a one-year licence signed by the server and stored on the device. No accounts are needed.
Users can restore Plus on another device with their Razorpay payment ID.
