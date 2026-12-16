// How the host of the upgrade test adds the plugin to its Payload config. Both the old
// version and the build load this file, so it uses only what both export.
import { payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'

export default () => ({
  collections: [{ slug: 'users', auth: true, fields: [] }],
  plugins: [
    payloadFeatureFlags({
      // A field of the host's own on the flags collection, as a host adds one.
      collectionOverrides: {
        fields: ({ defaultFields }) => [...defaultFields, { name: 'owner', type: 'text' }],
      },
      publicEndpoint: true,
    }),
  ],
})
