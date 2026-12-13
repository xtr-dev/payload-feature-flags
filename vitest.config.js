import path from 'path'
import { loadEnv } from 'payload/node'
import { fileURLToPath } from 'url'
import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig } from 'vitest/config'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default defineConfig(() => {
  loadEnv(path.resolve(dirname, './dev'))

  return {
    plugins: [
      tsconfigPaths({
        ignoreConfigErrors: true,
      }),
    ],
    test: {
      // vitest 5 clears every mock's recorded calls before each test by default. vitest 4
      // did not, and these suites were written for that: a test may assert on calls that a
      // beforeAll hook or an earlier test recorded. Keep the old behaviour.
      clearMocks: false,
      environment: 'node',
      hookTimeout: 30_000,
      testTimeout: 30_000,
      // Type-level tests (dev/*.test-d.ts) compare the exported types with the
      // document type Payload generates in dev/payload-types.ts. Only errors
      // inside the test files count here: the program in dev/tsconfig.json
      // also holds the demo app and, after a build, Next's generated route
      // types, and those are type-checked by `pnpm dev:build` instead.
      typecheck: {
        enabled: true,
        ignoreSourceErrors: true,
        include: ['dev/**/*.test-d.ts'],
        tsconfig: './dev/tsconfig.json',
      },
    },
  }
})
