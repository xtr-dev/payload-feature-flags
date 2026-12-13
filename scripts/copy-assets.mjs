// Copies the non-TypeScript files of src/ (styles, fonts, images, JSON, HTML) to the same
// relative path in dist/. tsc and swc emit only compiled TypeScript, so a file the source
// imports or reads at runtime would otherwise be missing from the published package.
//
// This replaces the `copyfiles` package, whose only release line depends on glob 7; glob
// has a published advisory that is fixed in glob 14 only. The script needs no dependency.
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ASSET_EXTENSIONS = new Set([
  '.css',
  '.eot',
  '.html',
  '.jpg',
  '.json',
  '.png',
  '.scss',
  '.svg',
  '.ttf',
  '.woff',
  '.woff2',
])

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.join(root, 'src')
const outputDir = path.join(root, 'dist')

let copied = 0
for (const entry of readdirSync(sourceDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !ASSET_EXTENSIONS.has(path.extname(entry.name))) {
    continue
  }
  const sourceFile = path.join(entry.parentPath, entry.name)
  const outputFile = path.join(outputDir, path.relative(sourceDir, sourceFile))
  mkdirSync(path.dirname(outputFile), { recursive: true })
  cpSync(sourceFile, outputFile)
  copied += 1
}

console.log(`Copied ${copied} asset file${copied === 1 ? '' : 's'} from src/ to dist/.`)
