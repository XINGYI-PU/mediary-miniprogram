# Architecture

## Frontend

The application uses native WXML, WXSS and CommonJS JavaScript. `pages/home` renders four logical tabs from one page, with derived time groups for today's doses, active plans, inactive plans and dated history. Grouping never rewrites persisted history.

`services/store.js` is the data boundary. Cloud mode invokes `api` with the selected operation and the phone's time zone; demo mode operates on device storage. Client identity fields are not trusted. Diagnostics contain operation metadata, failure stage, error code and an available request identifier; they omit inputs, medicine names, notes and raw upstream errors.

`utils/i18n.js` persists the language preference and normalizes the language supplied by WeChat. The brand remains Medic日记 in all three interfaces. `version.js` is the source-release version, not a platform-generated package identifier.

## Shared domain

`cloudfunctions/api/domain.js` owns date/time conversion, plan validation, course rules, dose identity, recording, next-dose calculation and slot mutation preparation. The frontend and reminder scheduler receive identical copies through `npm run sync:domain`.

Local named time zones are used when available; otherwise the device UTC offset is supplied. Reopening the Mini Program after a phone time-zone change allows cloud state and pending jobs to synchronize. Tests cover half-hour/negative offsets and supported daylight-saving transitions.

## Cloud functions

| Function       | Responsibility                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| `api`          | Derives the account key from WeChat OPENID, validates operations and performs transactional state changes |
| `remind`       | Processes due pending jobs from a server-only timer and sends subscription messages                       |
| `prescription` | Enforces consent/quotas and calls OCR and model providers                                                 |

The `users` document holds plans, bounded records, reminder state and request receipts. `reminders` stores at most one job per account. `family` stores relationship indexes and invitations. `prescriptionQuota` stores per-account and global counters, not prescription contents.

Batch creation/import validates every item before committing. Slot edits compare normalized original plan snapshots to reject stale changes. Request receipts are bounded to 50; safe-retry guarantees rely on retaining the corresponding receipt and the unchanged request. Client drafts are not recovered after closing the application.

Slot recording ignores already recorded doses instead of overwriting them. Slot deletion removes only the selected time and keeps a multi-time medicine's remaining schedule. Name, dose, date and note edits affect the medicine's full plan, as explained in the form.

## Shared-data deletion

Deletion updates the current account's medication state and current family relationships in one transaction. An in-flight reminder prevents the affected cleanup. Permissions and network failures must not be treated as missing data.

A counterpart index that becomes empty is deleted rather than written with `set({ data: {} })`; the SDK rejects an empty payload. Multiple changes to the same counterpart are merged before writing. Other users' medication documents and unrelated relationships are retained.

## Reminder state

Pending tasks are claimed transactionally before sending. Recorded, inactive, out-of-course and expired doses do not receive stale reminders. Ambiguous delivery is not automatically resent. A stuck sending task requires an administrator to verify the outcome before recovery.

One-time mode does not schedule another message after sending. Existing long-term code requires a legitimately approved template and is not activated by this source release.
