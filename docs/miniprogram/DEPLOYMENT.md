# Deployment

## Prepare a private local configuration

Run `node scripts/setup-demo.js` first. Then configure your ignored files:

- `project.config.json`: your registered Mini Program AppID.
- `miniprogram/config.js`: `demo: false`, your cloud `envId`, an approved subscription `templateId`, and `subscriptionMode: 'once'`.

Confirm that WeChat DevTools and the frontend point to the same environment. Do not overwrite an existing personal configuration with the public demo examples. Keep enhanced compilation disabled and omit lazy code loading.

## Database

Create `users`, `reminders`, and `family`. Create `prescriptionQuota` if recognition is enabled. Configure each collection so clients cannot read or write it:

```json
{ "read": false, "write": false }
```

Cloud functions validate identity and access. Add the reminder query index on `status` ascending and `dueAt` ascending. Family sharing needs its collection even though medication deletion tolerates a clearly absent, unused family collection in the repaired code.

## Deploy functions

Use the matching environment in WeChat DevTools. Upload `api`, `remind`, and optionally `prescription` using **Upload and deploy: install dependencies in the cloud**. Confirm completion instead of treating local compilation as a deployment.

For an existing function, update it rather than create a duplicate. If `ResourceInUse.FunctionName` appears, synchronize the cloud-function list and update the existing function. Do not delete it or download old code over your local working files. Incremental CLI updates are also available when the DevTools service port is enabled by the operator.

Preserve cloud environment variables during updates. `api/slots.js` must accompany `api/index.js` for slot operations. The shared domain copies must remain synchronized.

Use a provider-supported runtime compatible with the pinned SDK and verify it in your environment. For this multi-document API, a 20-second function timeout is a practical starting point for testing instead of the default 3 seconds; validate actual duration and the client timeout. Changing a timeout is not a substitute for checking errors or transactions.

## Subscription variables

Configure `api`:

| Variable            | Value                                            |
| ------------------- | ------------------------------------------------ |
| `TEMPLATE_ID`       | Your approved template ID, matching the frontend |
| `SUBSCRIPTION_MODE` | `once`                                           |

Configure `remind`:

| Variable            | Value                                                  |
| ------------------- | ------------------------------------------------------ |
| `TEMPLATE_ID`       | The same template ID                                   |
| `FIELD_NAME`        | Template medicine-name field, matching `thingN`        |
| `FIELD_DOSE`        | Template dose/details field, matching `thingN`         |
| `FIELD_TIME`        | Template scheduled-time field, matching `timeN`        |
| `MINIPROGRAM_STATE` | `developer`, `trial`, or `formal` for the actual build |

The three message field identifiers must be distinct. `remind/config.json` includes `subscribeMessage.send` permission and the `everyMinute` timer with cron expression `0 * * * * * *`. Confirm that the timer exists in the real environment after deployment. Do not expose the scheduler to anonymous or HTTP clients.

Authorization must be initiated by the user's tap. New or materially changed schedules may invalidate affected one-time reminders; the user must subscribe again. Do not switch to `longterm` without an approved applicable long-term template.

## Optional prescription service

Enable Tencent Cloud GeneralAccurateOCR and an authorized TokenHub Hunyuan model, then configure only `prescription`:

| Variable                          | Purpose                                                          |
| --------------------------------- | ---------------------------------------------------------------- |
| `RX_ENABLED`                      | `true` to enable recognition                                     |
| `OCR_SECRET_ID`, `OCR_SECRET_KEY` | Least-privilege OCR credentials                                  |
| `OCR_REGION`                      | Optional, defaults to `ap-guangzhou`                             |
| `HUNYUAN_API_KEY`                 | TokenHub API credential                                          |
| `HUNYUAN_MODEL`                   | Authorized model ID, such as `hy3` when available to the account |
| `RX_DAILY_LIMIT`                  | Optional global step-call limit; defaults to 100                 |

The model endpoint is fixed to `tokenhub.tencentmaas.com/v1/chat/completions`. Keys must not be placed in frontend code, Git history or chat messages. Configure function and client timeouts for the two outbound stages and verify the full flow on a phone.

Input is one selected JPG/PNG up to 600 KB; OCR text is limited to 12,000 characters and candidates to 20. Non-daily, as-needed, tapering and variable-dose instructions are blocked from fixed-daily import. The user supplies exact times and confirms each selected medicine. Service quotas reset by the server's UTC day and are separate from phone-local reminders.

## Troubleshooting

| Symptom                                            | Check                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| New slot operation is unsupported                  | Verify `api` code, `slots.js`, environment and update completion                                                       |
| Delete my data returns a generic error             | Inspect client `[api-client-error]` and the corresponding cloud request; verify the empty-family-index fix is deployed |
| Cloud log list is empty                            | Broaden the time range, run the query, or inspect client diagnostics in DevTools Console                               |
| Cloud function upload reports an existing name     | Synchronize and update the existing function                                                                           |
| CLI reports the service port is disabled           | Enable the port in DevTools security settings and wait for the setting to take effect                                  |
| Message result is unknown or sending remains stuck | Verify provider outcome before recovery; do not reset the job to pending and blindly resend                            |

Before WeChat submission, complete the operator/contact/privacy fields and platform privacy declarations, check database rules and backups, review dependency advisories, and run the [device checklist](TESTING.md). GitHub publishing does not perform WeChat deployment, review or submission.
