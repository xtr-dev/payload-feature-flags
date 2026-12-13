// Pieces for @payloadcms/plugin-mcp. This is the only entry point that
// imports `zod` and the MCP plugin's types, so an app that does not use MCP
// needs neither installed.
export { featureFlagsMcp } from '../mcp/featureFlagsMcp.js'
export type { FeatureFlagsMcpOptions, FeatureFlagsMcpParts } from '../mcp/featureFlagsMcp.js'
export { mergeMcp } from '../mcp/mergeMcp.js'
export type { FeatureFlagsMcpReadTool, FeatureFlagsMcpWriteTool } from '../mcp/tools.js'
