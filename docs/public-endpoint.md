# Public endpoint

The public endpoint is a route the plugin can add to Payload's REST API. It lets the client hooks work for logged-out visitors while the collection's `read` access stays closed. Turn it on with `payloadFeatureFlags({ publicEndpoint: true })` and call the hooks with `source: 'public'`:

```typescript
const { isInRollout } = useRolloutCheck('new-checkout', userId, { source: 'public' })
const { variant } = useVariantSelection('new-checkout', userId, { source: 'public' })
```

The hooks send requests like this one. `no-such-flag` stands for a name without a flag:

```text
GET /api/feature-flags/evaluate?names=new-checkout,no-such-flag&userId=visitor-8

{
  "flags": {
    "new-checkout": { "name": "new-checkout", "enabled": true, "variant": "one-page", "inRollout": true },
    "no-such-flag": { "name": "no-such-flag", "enabled": false, "variant": null, "inRollout": false }
  }
}
```

- `names` holds the flag names, separated by commas.
- A name that contains a comma goes in a `name` parameter of its own (`?name=a,b&name=c`), which is not split. The hooks pick the form that fits.
- One request takes at most 100 names. Without any name, or with more than 100, the response is `400` with `{ error }`.
- A failed database read gives `500` with `{ error }` and a fixed message.
- The endpoint includes `variant` and `inRollout` only when the request sends a `userId` that is not empty. They follow the same rules as `getUserVariant` and `isUserInRollout`.
- Every requested name is answered. A name with no flag gets `enabled: false`, the same as a disabled flag, and the endpoint never lists flags.
- The path uses the collection slug: `/api/<slug>/evaluate`.
- The response types are exported as `PublicFeatureFlagsResponse` and `PublicFeatureFlag`.

The endpoint requires no authentication and skips the collection's access rules. Anyone can ask whether a flag they can name is enabled, which also confirms that an enabled flag exists, and anyone can ask for the rollout result and variant of any `userId`. Do not put secrets in flag names. Descriptions, percentages, weights, tags and metadata are never returned.

The plugin applies no rate limit and sets no HTTP caching headers on this endpoint. The endpoint reads the database on every request and does not use the `cache` option, so limit the request rate in your reverse proxy or CDN if that matters to you.

The plugin leaves the endpoint out, without a warning, when `publicEndpoint` is off, when the [`disabled`](reference.md#plugin-options) option is `true` and when `collectionOverrides.endpoints` is `false`. Hooks called with `source: 'public'` then get an error, `Failed to fetch feature flags: 403` for a logged-out visitor and `Failed to fetch feature flags: 404` for a logged-in user, and every flag reads as off.

Over HTTP/1.1, which is what a local dev server speaks, the status text follows the code: `403 Forbidden` and `404 Not Found`. The error comes from Payload's route for one document, which takes `evaluate` as a document ID.
