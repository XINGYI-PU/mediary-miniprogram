# Changelog

## 1.1.1 — 2026-12-13

- Build the Mini Program as ES5 with inline helpers and verify cold starts for all four pages.
- Offer the next reminder subscription after a confirmed record when no reminder is pending or being sent.
- Add a build step to CI and keep generated client configuration out of Git.
- Publish the Mini Program under MIT. The Android source is now available separately under MIT in [mediary-android](https://github.com/XINGYI-PU/mediary-android).

## 1.1.0 — 2026-10-12

WeChat Mini Program source release. This version is separate from the native Mediary App and is not a WeChat platform publication record.

### Product snapshot

- Time-based Today, Plans and Records with grouped medicine names and per-intake doses.
- Multi-medicine creation and prescription import with shared course dates and notes.
- One Taken/Skip and one Edit/Delete pair per time card, with atomic cloud operations and safe retries.
- Source version displayed in Me; Chinese, English and Korean interfaces.
- One-time subscription reminders; approved long-term templates remain a prerequisite for long-term mode.

### Reliability

- Preserve other reminder times and historical snapshots during slot changes.
- Keep mixed legacy dates/notes until explicitly edited.
- Delete empty counterpart family indexes instead of submitting an SDK-invalid empty payload.
- Merge reciprocal sharing cleanup while retaining unrelated relationships and counterpart medication data.
- Keep local views until deletion is confirmed; emit metadata-only client diagnostics.

### Repository preparation

- Standardized JavaScript, JSON, WXSS and WXML formatting and source-version checks.
- English README, architecture, deployment and validation guides.
- Reproducible dependency locks, compiler guards, demo setup and Mini Program-only export.
- Public source excludes the native App, personal configuration, temporary downloads, database content and credentials.

### Validation boundaries

Local tests and static/format checks are recorded in the repository release. Real device layouts, notification delivery, corrected full recognition import and final deletion behavior require the corresponding device/cloud acceptance results.

## Historical baseline

Earlier development notes referenced source versions through 1.0.8. Version 1.1.0 consolidates the later time-slot and data-cleanup changes without rewriting existing users' stored data or enabling enhanced compilation/lazy loading.
