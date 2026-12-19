# Access control

The plugin's default access rules for the collection are:

| Operation | Who is allowed |
| --- | --- |
| `create`, `update`, `delete` | A logged-in user of the admin auth collection: the collection named in Payload's `admin.user`, which is `users` unless you changed it. |
| `read` | Any logged-in user of any auth collection. This is Payload's own default. |

Every user of the admin auth collection can change flags, whatever role fields you gave that collection. Users of other auth collections, such as customers or members, can read whole flags but get `403 Forbidden` on writes. Logged-out visitors cannot read flags over the REST or GraphQL API. By default the [client hooks](client-hooks.md) read the REST API, so for a logged-out visitor they return an error and every flag reads as off.

Set your own rules through the `collectionOverrides.access` plugin option. Operations you leave out keep the plugin's defaults, so a policy of your own sets all four. This one gives flags to staff only: users of `users` read them, and of those only admins change them, here with a `role` field of your own on `users`.

```typescript
import type { Access } from 'payload'

// Staff are the users of `users`, the admin auth collection.
const isStaff: Access = ({ req: { user } }) => user?.collection === 'users'
const isStaffAdmin: Access = ({ req: { user } }) => user?.collection === 'users' && user.role === 'admin'

payloadFeatureFlags({
  collectionOverrides: {
    access: {
      // Keeps whole flags (percentages, weights, metadata) away from customers.
      read: isStaff,
      create: isStaffAdmin,
      update: isStaffAdmin,
      delete: isStaffAdmin,
    },
  },
})
```

With this policy, an admin can do everything and other staff can only read. Customers and logged-out visitors cannot read or change flags: the REST API answers `403 Forbidden`.

To let logged-out visitors use the client hooks, choose one of:

- Turn on the [public endpoint](public-endpoint.md) and call the hooks with `source: 'public'`. Visitors can then learn only the on/off state, rollout result and variant of flags they can name.
- Set `read: () => true`. Visitors can then list every flag with its description, rollout percentage, variant weights, tags and metadata.

The helpers use Payload's Local API with its default `overrideAccess: true`, so they read flags regardless of these rules. The [dashboard](admin-dashboard.md) follows the rules: it lists the flags the logged-in user may read.

Flags evaluated in the browser are not an authorisation mechanism. The user ID comes from the client, so a visitor can pass any ID and get the matching variant. Enforce anything that must be enforced on the server.
