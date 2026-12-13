import type { mcpPlugin, MCPPluginConfig } from '@payloadcms/plugin-mcp'

import { describe, expectTypeOf, test } from 'vitest'

import type { FeatureFlagsMcpParts } from '../src/exports/mcp.js'

import { featureFlagsMcp, mergeMcp } from '../src/exports/mcp.js'

// The host passes what `featureFlagsMcp()` returns to `mcpPlugin`. These
// checks fail when a release of @payloadcms/plugin-mcp changes the shape of
// its options (a tool's handler signature, the `collections` entry) so that
// the pieces no longer fit, which no run-time test would notice.

type McpPluginOptions = Parameters<typeof mcpPlugin>[0]
type McpOptions = NonNullable<MCPPluginConfig['mcp']>

describe('featureFlagsMcp', () => {
  test('returns options that mcpPlugin accepts as they are', () => {
    expectTypeOf(featureFlagsMcp()).toExtend<McpPluginOptions>()
    expectTypeOf<FeatureFlagsMcpParts>().toExtend<MCPPluginConfig>()
  })

  test('its tools are entries of mcp.tools and its collections entries of collections', () => {
    expectTypeOf<FeatureFlagsMcpParts['mcp']['tools']>().toExtend<NonNullable<McpOptions['tools']>>()
    expectTypeOf<FeatureFlagsMcpParts['collections']>().toExtend<NonNullable<MCPPluginConfig['collections']>>()
  })

  test('can be spread next to options of the host', () => {
    const parts = featureFlagsMcp({ tools: { explain: false }, write: ['setEnabled', 'setRollout'] })
    const options: McpPluginOptions = {
      ...parts,
      mcp: { ...parts.mcp, serverOptions: { instructions: 'Demo app.' } },
      userCollection: 'users',
    }
    expectTypeOf(options).toExtend<MCPPluginConfig>()
  })

  test('refuses a tool name that does not exist, and a write tool among the read tools', () => {
    // @ts-expect-error -- `remove` is not a tool
    featureFlagsMcp({ tools: { remove: false } })
    // @ts-expect-error -- write tools are asked for with `write`, not switched with `tools`
    featureFlagsMcp({ tools: { setEnabled: true } })
    // @ts-expect-error -- `list` is a read tool
    featureFlagsMcp({ write: ['list'] })
    // @ts-expect-error -- `setEverything` is not a tool
    featureFlagsMcp({ write: ['setEverything'] })
  })

  test('accepts a list of write tools kept in a const', () => {
    const write = ['setEnabled'] as const
    featureFlagsMcp({ write })
  })
})

describe('mergeMcp', () => {
  test('takes the pieces of several plugins and the host and returns mcpPlugin options', () => {
    const merged = mergeMcp(featureFlagsMcp(), { collections: { posts: { enabled: true } } }, { disabled: false })
    expectTypeOf(merged).toEqualTypeOf<MCPPluginConfig>()
    expectTypeOf(merged).toExtend<McpPluginOptions>()
  })
})
