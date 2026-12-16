// Runs the upgrade test of this plugin: `node upgrade-test/run.mjs`, after a build.
//
// The test itself is shared by the xtr-dev plugins and lives in xtr-dev/.github, where
// upgrade-test/README.md describes it. This file downloads the runner at the version
// below and starts it on this checkout with the arguments it was given, for example
// `--adapter postgres` or `--mode push`. With UPGRADE_TEST_RUNNER set to the path of a
// runner.mjs (a local checkout of xtr-dev/.github) that file is used and nothing is
// downloaded.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// A tag, branch or commit of xtr-dev/.github. Pinned to the commit that added the upgrade
// test; it becomes `v1`, the tag the workflow files of this repository pin, once that tag
// includes the upgrade test. .github/workflows/ci.yml pins the same commit.
const RUNNER_REF = 'b42d50a39052b6dc0f1c4bbbd1c30c1481fa4070'

const pluginDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const downloadedRunner = async () => {
  const file = path.join(pluginDirectory, 'node_modules', '.cache', 'xtr-dev-upgrade-test', RUNNER_REF, 'runner.mjs')
  const url = `https://raw.githubusercontent.com/xtr-dev/.github/${RUNNER_REF}/upgrade-test/runner.mjs`
  try {
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, await response.text())
  } catch (error) {
    // The copy of an earlier run serves when the network does not.
    if (!existsSync(file)) {
      throw new Error(`Could not download the upgrade test runner from ${url}: ${error.message}`)
    }
    console.warn(`Could not download the upgrade test runner (${error.message}); using the copy of an earlier run: ${readFileSync(file, 'utf8').length} bytes`)
  }
  return file
}

const runner = process.env.UPGRADE_TEST_RUNNER
  ? path.resolve(process.env.UPGRADE_TEST_RUNNER)
  : await downloadedRunner().catch((error) => {
      console.error(error.message)
      process.exit(1)
    })
const { status } = spawnSync(process.execPath, [runner, '--plugin', pluginDirectory, ...process.argv.slice(2)], { stdio: 'inherit' })
process.exit(status ?? 1)
