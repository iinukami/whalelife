/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { createHash } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";

// Keep the previous verified build usable. Select the exact version by the
// digest of the input file, independent of the local name or its contents list.
const builds = [
  {
    version: "0.7.0",
    fullSha: "82dd3182d4bff231e4587811a9c26f649bcc80372f33f21992afc00784560640",
    partSha: "f7093db0884db0ac0b882ebdc9f9d4c5ba7a848147ae2193448ddbdcc6af9313",
    inventorySha: "3a259a6c890798f69ce102171ca096ef4090a18c56c0a19b4582e1f7fd98905e",
    sizeBytes: 88830854,
    fileCount: 394,
  },
  {
    version: "0.6.0",
    fullSha: "5b6858487bf0f44dc378ac04ab1ed758aca1ec3f642919b05008e2a5e0e094d9",
    partSha: "59500747ee354a83ec77c9174b46dd2d5fea7070a736f7a5fefdcdc5230c3291",
    inventorySha: "0fb37f2c5705e5e08376b61e9696911ab4d76d7e74c334081f82fb6f208093e0",
    sizeBytes: 88669407,
    fileCount: 386,
  },
];
const decoderPaths = new Set(["ffmpeg.exe", "ffprobe.exe", "LICENSE", "README.txt"]
  .map(name => "runtime/ffmpeg/win32-x64/" + name));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

const [command, input, output, ...extra] = process.argv.slice(2);
if (!input || extra.length || !((command === "build" && output) || (command === "check" && !output))) {
  throw Error("用法：vision-without-decoders.mjs build <完整本地包> <程序包输出文件> 或 check <程序包>");
}
const info = await lstat(input);
if (!info.isFile() || info.size > Math.max(...builds.map(b => b.sizeBytes))) throw Error("输入不是受支持的发行包");
let compressed = await readFile(input);
const inputSha = digest(compressed);
const build = builds.find(b => inputSha === (command === "build" ? b.fullSha : b.partSha));
if (!build) throw Error("输入与已核验的视听理解发行包不匹配");
const { inventorySha } = build;
const inventory = await readFile(new URL("../inventories/" + inventorySha + ".json", import.meta.url));
if (digest(inventory) !== inventorySha) throw Error("视听理解完整文件清单校验失败");
const allFiles = JSON.parse(inventory).files;
const programFiles = allFiles.filter(file => !decoderPaths.has(file.path));
if (allFiles.length !== build.fileCount || decoderPaths.size !== allFiles.length - programFiles.length ||
    [...decoderPaths].some(path => !allFiles.some(file => file.path === path))) throw Error("未找到指定的四项外部组件");

function header(files) {
  return Buffer.from(JSON.stringify({ format: 1, files }) + "\n");
}

// This is an offline tool for pinned builds. Decompression is bounded by
// its trusted inventory, and every member is checked without extracting paths.
function verifiedContents(compressed, files) {
  const expectedHeader = header(files);
  const expectedSize = files.reduce((size, file) => size + file.size, expectedHeader.length);
  const raw = gunzipSync(compressed, { maxOutputLength: expectedSize });
  if (raw.length !== expectedSize || !raw.subarray(0, expectedHeader.length).equals(expectedHeader)) {
    throw Error("安装包文件清单或内容长度不同");
  }
  const contents = [];
  let offset = expectedHeader.length;
  for (const file of files) {
    const bytes = raw.subarray(offset, offset + file.size);
    if (digest(bytes) !== file.sha256) throw Error("程序文件校验失败：" + file.path);
    contents.push(bytes);
    offset += file.size;
  }
  return contents;
}

if (command === "build") {
  const contents = verifiedContents(compressed, allFiles);
  const selected = contents.filter((_, index) => !decoderPaths.has(allFiles[index].path));
  compressed = gzipSync(Buffer.concat([header(programFiles), ...selected]), { level: 6 });
}
const parts = verifiedContents(compressed, programFiles);
// Reject hidden gzip headers, extra members or trailing data even when an
// inflater would ignore them. This also pins the canonical package encoding.
const canonical = gzipSync(Buffer.concat([header(programFiles), ...parts]), { level: 6 });
if (digest(compressed) !== build.partSha || !compressed.equals(canonical)) throw Error("程序包压缩内容与规范封装不同");
if (command === "build") await writeFile(output, compressed, { flag: "wx" });
console.log(JSON.stringify({
  sha256: digest(compressed), sizeBytes: compressed.length, fileCount: programFiles.length,
  inventorySha256: digest(header(programFiles)), installedInventorySha256: inventorySha,
}));
