# Validation

## Automated checks

```sh
npm ci
node scripts/setup-demo.js
npm run build
npm test
npm run check
npm run format:check
```

The suite covers phone-local dates, daylight-saving cases, time groups, course validation, history snapshots, atomic batches, stale slot edits, request replay, slot recording, identity isolation, family access, deletion rollback, language selection, keyboard geometry and mocked OCR/model processing.

The empty-family-index defect was reproduced offline using the deployed SDK. The database mocks now reject empty `set` payloads and cover deletion with one relationship, reciprocal sharing and an unrelated counterpart relationship.

These tests do not send subscription messages, call paid recognition services or delete real user data. Static checks verify routes, WXML directives, source versions, compiler guards and byte-identical domain copies.

## Device and actual cloud checklist

- Test all four tabs and empty states in Chinese, English and Korean, including long medicine names and larger system text.
- Verify one daily time with several medicines, the list-bottom add button, shared optional dates/notes, and name/dose validation.
- Check focused inputs remain visible when the keyboard appears and the sheet restores its height when it closes.
- Test one Taken/Skip pair per time, unchanged previously recorded doses, and independence of other times.
- Test one Edit/Delete pair per plan card; deleting one time must preserve other times and historical snapshots.
- Verify old medicines with different dates/notes keep their values until a shared field is explicitly changed.
- Test unknown save results, repeated requests, stale snapshots, and atomic rejection rather than partial writes.
- With separate WeChat accounts, verify identity isolation, owner-confirmed sharing, expiry, revocation and current-day-only access.
- In disposable test accounts, confirm deletion clears only the current account's medication data and current relationships; the counterpart's medicines and unrelated sharing must remain.
- Verify cancellation, rejection and a pending/in-flight/uncertain reminder without duplicate delivery.
- In one-time mode, receive one authorized service notification; verify that another notification requires fresh authorization.
- Verify local-time scheduling after time-zone changes and reopening the Mini Program.
- Test recognition from image through OCR review, model organization, manual additions, per-item confirmation, import and re-subscription.
- Complete privacy/operator information, verify cloud rules/backups and review platform eligibility before distribution.

## Known verification limits

The source release records local checks separately from real-cloud/device results. The deletion repair was deployed and its cloud files were downloaded again for hash verification during development; a real-user deletion result is not established merely by that comparison.

OCR has worked on a device, but the complete corrected organization/import workflow still needs an end-to-end device result. Current reminders use one-time templates. No permanent-reminder or production-readiness claim is made.
