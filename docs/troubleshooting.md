# Troubleshooting

- **The dashboard or list view shows a missing component error.** Run `payload generate:importmap`.
- **The client hooks return `Failed to fetch feature flags: 403`, or flags are always off for logged-out visitors.** The visitor has no `read` access. Over HTTP/1.1 the error reads `403 Forbidden`. See [Access control](access-control.md).
- **A flag with a rollout percentage is on for everyone.** `isFeatureEnabled` and `useFeatureFlag` ignore the percentage. Use `isUserInRollout` or `useRolloutCheck`.
- **A page keeps showing a flag's old value.** The page is prerendered. See [Static rendering](server-helpers.md#static-rendering). With `cache` on, a change from outside the app process shows after `revalidate` seconds. See [Caching](custom-cache.md).
- **Creating or changing a flag over the API returns `403 Forbidden`.** Writes need a user of the admin auth collection. See [Access control](access-control.md).
- **The database reports a missing `feature_flags` table.** Create and run a migration. See [Quick start](https://github.com/xtr-dev/payload-feature-flags/blob/main/README.md#quick-start), step 4.
