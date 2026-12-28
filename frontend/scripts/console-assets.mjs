/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { copyFile, readFile, readdir } from 'node:fs/promises'
import { consoleAssets } from './console-files.mjs'

const checkOnly = process.argv.includes('--check')
const dist = new URL('../dist/', import.meta.url)
const target = new URL('../../core/ui/', import.meta.url)
const files = await readdir(dist, { withFileTypes: true })
const missing = consoleAssets.filter(name => !files.some(file => file.name === name && file.isFile()))
const extra = files.filter(file => !consoleAssets.includes(file.name)).map(file => file.name)
if (missing.length || extra.length) {
  throw new Error(`新版控制台产物清单不符，缺少 ${missing.join(', ') || '无'}，多出 ${extra.join(', ') || '无'}`)
}

// CI 只读比较，避免重建补齐漏交的文件，也不把经典控制台的修改计入差异。
for (const name of consoleAssets) {
  const built = new URL(name, dist)
  const shipped = new URL(name, target)
  if (checkOnly) {
    if (!(await readFile(built)).equals(await readFile(shipped))) {
      throw new Error(`core/ui/${name} 与构建结果不一致，请在 frontend 运行 pnpm run build 并提交产物`)
    }
  } else {
    await copyFile(built, shipped)
  }
}
