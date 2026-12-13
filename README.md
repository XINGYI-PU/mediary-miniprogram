# Medic日记 · 微信小程序

按时间整理用药计划，一次记录同一时段的多种药品，在「记录」中按日期回看。支持中文、English 和 한국어。

| 版本                   | 访问与下载                                                                                                                                   | 源码                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 微信小程序 · Medic日记 | [微信扫码打开](#微信访问)                                                                                                                    | [v1.1.1](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/v1.1.1) · [MIT 开源](LICENSE) |
| Android · Mediary      | [下载 0.3.0 体验版 APK](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/Mediary-0.3.0-preview.apk) | 闭源                                                                                                 |

## 微信访问

用微信「扫一扫」扫描下方小程序码，打开 **Medic日记**。如果正在手机上浏览，可先[保存小程序码](docs/miniprogram/wechat-code.jpg)，再从微信「扫一扫」的相册中选取图片。

<img src="docs/miniprogram/wechat-code.jpg" alt="Medic日记微信小程序码" width="260" />

## Android 体验版

**[下载 Mediary 0.3.0 APK](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/Mediary-0.3.0-preview.apk)** · 65.3 MiB · [安装说明与 SHA-256 校验文件](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/android-v0.3.0-preview)

支持 Android 7.0 及以上版本（arm64-v8a、x86_64）。此体验版使用开发签名，构建于 2026-10-30。请下载以 `.apk` 结尾的文件。

## 本地演示

安装 Node.js 20 或更高版本和微信开发者工具，在项目根目录运行以下命令。

```sh
npm ci --ignore-scripts
node scripts/setup-demo.js
npm run build
```

在微信开发者工具中导入项目根目录。演示数据仅保存在本机，订阅提醒、家人共享和处方识别需另外[配置云服务](docs/miniprogram/DEPLOYMENT.md)。修改源码或本地配置后请重新运行 `npm run build`。

## 开源范围

本仓库的微信小程序、配套云函数、测试和构建工具采用 [MIT 许可证](LICENSE)。Android 应用闭源，体验版 APK 可公开下载。

---

## Medic Diary for WeChat

**Mini Program source version 1.1.1 · 2026-12-13** · [MIT](LICENSE) · [Download the Android preview APK](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/Mediary-0.3.0-preview.apk)

Organize medication schedules by time, record doses and request subscription reminders. Scan the [Mini Program code](#微信访问) with WeChat to open Medic Diary. To preview the Mini Program locally, follow the demo instructions below.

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
npm ci --ignore-scripts
node scripts/setup-demo.js
npm run build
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
| `npm run build`                       | Generate the DevTools client in `miniprogram-build/`                  |
| `npm test`                            | Run domain, cloud, UI behavior, sharing, language and import tests    |
| `npm run check`                       | Validate JS/JSON, WXML directives, routes, versions and shared copies |
| `npm run format`                      | Format maintained JavaScript, JSON, WXSS, WXML and English docs       |
| `npm run format:check`                | Check formatting without writing files                                |
| `npm run sync:domain`                 | Copy the canonical domain module into its two consumers               |
| `node scripts/setup-demo.js`          | Create missing local configuration safely                             |
| `node scripts/package-miniprogram.js` | Export a clean Mini Program-only source tree                          |

On Windows PowerShell, use `npm.cmd` when `npm` is blocked by script execution policy.

`cloudfunctions/api/domain.js` is the canonical shared module. Its copies in `miniprogram/utils/domain.js` and `cloudfunctions/remind/domain.js` must be byte-identical. Component lazy code loading is enabled (`requiredComponents`). ES6 transformation and enhanced compilation are disabled in both shared and local project settings to avoid the missing SWC helper failure observed with transformed code. Babel generates ES5 modules with inline helpers. Verify the resulting build on target phones before release. `npm run check` guards this combination, including local overrides.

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

### Mini Program release build

Run `npm run build` after changing `miniprogram/`, then `npm run check` and `npm test`. DevTools previews/uploads `miniprogram-build/` (ES5 with inline helpers), not the source directory. See `docs/miniprogram/DEPLOYMENT.md` for Android verification before resubmission.
