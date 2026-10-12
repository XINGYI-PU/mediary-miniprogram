# Medi Diary (Medi日记) — WeChat Mini Program

**Mini Program source version: 1.1.0** · Source release date: **2026-10-12**

A native WeChat Mini Program for organizing daily medication schedules by time, recording doses, and sending authorized subscription reminders. The interface supports Chinese, English, and Korean and uses system fonts with a health-dashboard layout.

This repository contains the **WeChat Mini Program only**, including its supporting cloud functions and tests. The separate Mediary native App is outside this distribution. A GitHub source release does not indicate approval or publication on the WeChat platform.

## Features

- Four tabs: **Today**, **Plans**, **Records**, and **Me**.
- Time-first cards listing the medicines and per-intake doses assigned to each time.
- Add multiple medicines together with one selected daily time and shared optional course dates and notes. No reminder time is preselected.
- One **Taken / Skip** action pair per time card, recording only that slot's unrecorded doses. Existing records are preserved.
- One **Edit / Delete** action pair per plan card. Removing a slot keeps other times and historical records; changes to medicine details apply to that medicine's complete plan.
- Atomic batch saves, stale-edit detection, and bounded request receipts for safe retries. An uncertain save keeps and locks the draft until its result is confirmed.
- Language preference in **Me**, following the language supplied by WeChat by default.
- Read-only family sharing after the owner confirms the relationship.
- Optional prescription import: image selection → Tencent Cloud OCR → user text review → TokenHub Hunyuan organization → time-based review → explicit confirmation → import.
- Local demo mode and WeChat Cloud Development mode.

## Reminder policy

The public defaults use **one-time subscription messages**. One authorization permits one corresponding message; it is not permanent permission. Reminders are scheduled from the phone's local time zone and delivered through WeChat's service notifications.

Long-term scheduling code exists for compatibility, but it must remain disabled unless the account has an approved, applicable long-term template. WeChat certification alone does not establish eligibility. Delivery depends on platform authorization, runtime state, and device settings.

## Quick start: local demo

Use Node.js 20 or newer for development checks and install WeChat DevTools separately.

```sh
npm ci
node scripts/setup-demo.js
npm test
npm run check
npm run format:check
```

Then import the repository root into WeChat DevTools. The setup script creates `project.config.json` and `miniprogram/config.js` from safe examples **only if those files do not already exist**.

The sample project uses `touristappid`; use a registered test AppID if your DevTools installation requires one. Demo mode stores data on the device, does not send reminders, and does not upload demo data to the cloud. Family sharing and prescription recognition require cloud configuration. Demo data is not automatically migrated to a cloud account.

## Configure cloud mode

1. Follow the [deployment guide](docs/miniprogram/DEPLOYMENT.md).
2. Configure the ignored local `project.config.json` and `miniprogram/config.js` with your own AppID, environment ID, and approved template ID.
3. Create the required database collections with client reads and writes disabled.
4. Install and deploy the cloud functions through WeChat DevTools using cloud-side dependency installation.
5. Verify the real environment, timer, subscriptions, account isolation, and device behavior before distributing a build.

API keys belong **only in cloud environment variables**. Do not add secrets, private configuration, database exports, prescription images, or diagnostic backups to this repository.

## Project structure

```text
miniprogram/                    Native pages, services, translations, assets
  pages/home/                   Today / Plans / Records / Me and plan forms
  pages/import/                 OCR text review and time-based import
  pages/family/                 Owner-confirmed, read-only family sharing
  pages/privacy/                Privacy and data explanation
  services/store.js             Cloud/demo data access and bounded diagnostics
  utils/domain.js               Synchronized domain logic
  utils/i18n.js, locales.js      Language preference and translations
  version.js                    Source version displayed in Me
cloudfunctions/
  api/                          Authenticated data operations and transactions
  remind/                       Server-only scheduled message delivery
  prescription/                 OCR, model processing, consent and quotas
scripts/                        Checks, formatting, demo setup and source export
tests/                          Node.js tests using isolated service mocks
docs/miniprogram/               English deployment, architecture and validation
```

## Development commands

| Command                               | Purpose                                                               |
| ------------------------------------- | --------------------------------------------------------------------- |
| `npm test`                            | Run domain, cloud, UI behavior, sharing, language and import tests    |
| `npm run check`                       | Validate JS/JSON, WXML directives, routes, versions and shared copies |
| `npm run format`                      | Format maintained JavaScript, JSON, WXSS, WXML and English docs       |
| `npm run format:check`                | Check formatting without writing files                                |
| `npm run sync:domain`                 | Copy the canonical domain module into its two consumers               |
| `node scripts/setup-demo.js`          | Create missing local configuration safely                             |
| `node scripts/package-miniprogram.js` | Export a clean Mini Program-only source tree                          |

On Windows PowerShell, use `npm.cmd` when `npm` is blocked by script execution policy.

`cloudfunctions/api/domain.js` is the canonical shared module. Its copies in `miniprogram/utils/domain.js` and `cloudfunctions/remind/domain.js` must be byte-identical. Enhanced compilation and lazy code loading remain disabled because they previously caused missing SWC runtime modules.

## Data and validation boundaries

- Up to **20 plans**, with up to **6 daily times per medicine**.
- Records are bounded to a **90-day window and 1,500 entries**, cleaned during supported reads/writes rather than by an automatic database TTL.
- Historical records keep the original medicine name, dose, note, and local recording time.
- Family views expose only the owner's current-day projection, not the full state or past history. Invitations expire after 24 hours; relationship events are bounded to eight.
- The application does not persist prescription images, OCR text, or model output in its database or business logs. Only confirmed plans, quota counters and bounded request summaries are stored. Provider retention is governed separately.
- Deleting medication data clears plans, records, reminders and current family relationships; quota counters and language preferences retain their existing policy.
- No export/recovery interface, idle-account cleanup, or production-scale record pagination is provided in this Mini Program snapshot.

The previous deletion failure involving an empty family index was reproduced against the real SDK and corrected. Local tests use mocked databases and delivery APIs; they do **not** prove device layout, actual notification delivery, platform approval, or successful deletion of a real user's data.

See [testing](docs/miniprogram/TESTING.md), [architecture](docs/miniprogram/ARCHITECTURE.md), and [release notes](CHANGELOG.md). Cloud SDK dependency advisories and operator/privacy placeholders still require a release review; this snapshot is not a security certification or a production-readiness claim.
