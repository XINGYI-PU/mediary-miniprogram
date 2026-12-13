<p align="center">
  <img src="docs/miniprogram/readme/wordmark.svg" width="320" alt="Medic Diary" />
</p>

<h3 align="center">Medic Diary for WeChat</h3>

<p align="center">See today’s schedule and log every medicine due at the same time in one step.</p>

<p align="center">
  <a href="#wechat-access"><strong>WeChat access</strong></a> · <a href="#features">Features</a> · <a href="#android-download">Android download</a> · <a href="#local-demo">Local demo</a> · <a href="#cloud-setup">Cloud setup</a> · <a href="#license">License</a>
</p>

<p align="center">
  <a href="https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/v1.1.1"><img src="docs/miniprogram/readme/wechat.svg" alt="WeChat · v1.1.1" /></a>
  <a href="LICENSE"><img src="docs/miniprogram/readme/license.svg" alt="License · MIT" /></a>
  <a href="https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/android-v0.3.0-preview"><img src="docs/miniprogram/readme/apk.svg" alt="APK · 0.3.0 preview" /></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**What’s due today?** Open Today to see each medicine and dose by time. Select Taken or Skip, then look up the entry by date in Records. You can use the Mini Program in WeChat without installing the Android app.

<a name="微信访问"></a>

## WeChat access

<p align="center">
  <a href="docs/miniprogram/wechat-code.jpg"><img src="docs/miniprogram/wechat-code.jpg" width="210" alt="WeChat Mini Program code for Medic Diary" /></a>
</p>

Scan the code in WeChat to open **Medic Diary**. On your phone, [save the image](docs/miniprogram/wechat-code.jpg), open Scan in WeChat and choose the image from your album.

## Features

<details>
<summary><strong>Plan and log by time</strong></summary>

Choose a time in Plans, add one or more medicines and enter each dose. They can share course dates and notes. In Today, Taken and Skip apply only to unrecorded doses in that time slot. Removing a slot preserves other times and past records. Editing a medicine’s details affects its entire plan. Changes to a group are saved together. If the result is uncertain, the draft stays locked until the app can confirm the outcome.

</details>

<details>
<summary><strong>Review past doses and switch languages</strong></summary>

Each entry in Records preserves the original medicine name, dose, note and local time. You can have up to 20 plans and six daily times per medicine. History covers up to 1,500 entries from the last 90 days. The interface follows WeChat by default. Choose Chinese, English or Korean in Me.

</details>

<details>
<summary><strong>Subscribe to the next reminder</strong></summary>

Each one-time authorization allows one WeChat service notification, scheduled in the phone’s local time zone. After logging a dose, you can subscribe again when no reminder is pending or being sent. Delivery depends on WeChat authorization and device settings. Long-term subscriptions require an approved, applicable template.

</details>

<details>
<summary><strong>Share today’s schedule with family</strong></summary>

Invitations expire after 24 hours. Once the owner confirms the relationship, family members can view only today’s schedule and records. They cannot edit plans or see past days. Deleting medication data clears plans, records, reminders and active sharing relationships. Language preferences and quota counters are managed separately.

</details>

<details>
<summary><strong>Import a plan from a prescription image</strong></summary>

With your consent, Tencent Cloud OCR extracts text from an image you select. Review the text and give separate consent for Hunyuan to group suggestions by time. Check each medicine, dose and time before confirming the import. The app does not store images, recognized text or model output in its database or business logs. Providers have their own retention policies.

</details>

## Android download

**[Download Mediary 0.3.0 preview APK](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/Mediary-0.3.0-preview.apk)** · 65.3 MiB · [Release notes](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/android-v0.3.0-preview) · [SHA-256 checksums](https://github.com/XINGYI-PU/mediary-miniprogram/releases/download/android-v0.3.0-preview/SHA256SUMS.txt)

Requires Android 7.0 or later on `arm64-v8a` or `x86_64`. This preview was built on 2026-10-30 and signed with a development certificate. Choose the `.apk` file. GitHub’s automatic source archives contain the WeChat Mini Program code.

<details>
<summary><strong>How do I verify the APK?</strong></summary>

Open PowerShell in your downloads folder and run the command below. Compare the result with this SHA-256 digest, ignoring letter case. If they differ, do not install the APK.

```powershell
Get-FileHash .\Mediary-0.3.0-preview.apk -Algorithm SHA256
```

```text
2a77fa47b9807d62dc646d912ccab2572d20452fec970db5b58aa86d6eeb8876
```

</details>

## Local demo

Install Node.js 20 or later and WeChat DevTools. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
node scripts/setup-demo.js
npm run build
```

Import the repository root into WeChat DevTools. Setup creates `project.config.json` and `miniprogram/config.js` only when missing. The example uses `touristappid`. Supply a registered test AppID if DevTools requires one.

Demo data stays on the device and does not migrate automatically to a cloud account. Demo mode sends no reminders. Family sharing and prescription recognition require cloud services.

<details>
<summary><strong>Editing, building and testing</strong></summary>

Run `npm run build` after editing `miniprogram/` or local configuration. DevTools reads the generated `miniprogram-build/` folder. The build produces ES5 with inline helpers. Keep component lazy loading enabled and disable ES6 transformation and enhanced compilation in DevTools.

```sh
npm test
npm run check
npm run format:check
```

Edit shared rules in `cloudfunctions/api/domain.js`, run `npm run sync:domain` to update both copies and rebuild. Tests use mock services. Check notification delivery and layouts on a physical device.

</details>

## Cloud setup

1. Follow the [deployment guide](docs/miniprogram/DEPLOYMENT.md) to set your local AppID, cloud environment ID and approved subscription template ID. Keep API keys exclusively in cloud function environment variables.
2. Create the database collections and disable direct client reads and writes. Use WeChat DevTools to deploy `api`, `remind` and `prescription` with cloud-side dependency installation.
3. Rebuild the client. Before submission, use the [device checklist](docs/miniprogram/TESTING.md) to verify timers, notifications, account isolation and prescription import. Review operator details, privacy disclosures and dependency advisories.

[Architecture](docs/miniprogram/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [Source release 1.1.1](https://github.com/XINGYI-PU/mediary-miniprogram/releases/tag/v1.1.1)

## License

The WeChat Mini Program, cloud functions, tests and build tools use the [MIT License](LICENSE). [Mediary for Android](https://github.com/XINGYI-PU/mediary-android) includes the Android client, account service and database deployment templates under its own [MIT License](https://github.com/XINGYI-PU/mediary-android/blob/main/LICENSE).
