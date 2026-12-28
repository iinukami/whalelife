/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

test("头像裁剪：任意比例居中裁剪为 512×768 的 cover 源矩形", async () => {
  const { coverCrop, AVATAR_WIDTH, AVATAR_HEIGHT } = await import(new URL("../core/ui/avatar-image.js", import.meta.url).href);
  assert.equal(AVATAR_WIDTH, 512);
  assert.equal(AVATAR_HEIGHT, 768);

  // 横图：高度铺满，左右居中裁掉
  assert.deepEqual(coverCrop(1000, 768), { sx: (1000 - 512) / 2, sy: 0, sw: 512, sh: 768 });
  // 竖图（偏窄）：宽度铺满，上下居中裁掉
  const tall = coverCrop(400, 1200);
  assert.equal(tall.sx, 0);
  assert.equal(tall.sw, 400);
  assert.equal(tall.sh, 600);
  assert.equal(tall.sy, 300);
  // 已经是 2:3：原样取整张
  assert.deepEqual(coverCrop(1024, 1536), { sx: 0, sy: 0, sw: 1024, sh: 1536 });
  // 正方形图
  const square = coverCrop(512, 512);
  assert.equal(square.sy, 0);
  assert.equal(square.sh, 512);
  assert.ok(Math.abs(square.sw - 512 * 2 / 3) < 1e-9);
  assert.ok(Math.abs(square.sx - (512 - square.sw) / 2) < 1e-9);

  assert.throws(() => coverCrop(0, 100), /尺寸无效/);
  assert.throws(() => coverCrop(100, -1), /尺寸无效/);
});

test("浏览器内图片转头像：任意图片 drawImage 居中裁剪到 512×768 并输出 PNG base64", async () => {
  const mod = await import(new URL("../core/ui/avatar-image.js", import.meta.url).href);
  const g: any = globalThis;
  const saved = { document: g.document, Image: g.Image, FileReader: g.FileReader };
  let drawn: any = null;
  class FakeReader {
    result = ""; onload: any; onerror: any;
    readAsDataURL(_file: any) { this.result = "data:image/jpeg;base64,AAAA"; queueMicrotask(() => this.onload?.()); }
  }
  class FakeImage {
    naturalWidth = 1000; naturalHeight = 768; width = 1000; height = 768; onload: any; onerror: any;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  }
  g.FileReader = FakeReader;
  g.Image = FakeImage;
  g.document = {
    createElement(tag: string) {
      if (tag !== "canvas") throw new Error("unexpected tag " + tag);
      const canvas: any = {
        width: 0, height: 0,
        getContext(kind: string) {
          if (kind !== "2d") return null;
          return { imageSmoothingEnabled: false, imageSmoothingQuality: "", drawImage(...args: any[]) { drawn = args; } };
        },
        toDataURL(type: string) {
          if (type !== "image/png") throw new Error("must encode png");
          return "data:image/png;base64,VBORw0KGgo=";
        },
      };
      return canvas;
    },
  };
  try {
    const result = await mod.imageFileToAvatarPng({ type: "image/jpeg", size: 12345, name: "a.jpg" });
    assert.equal(result.width, 512);
    assert.equal(result.height, 768);
    assert.equal(result.base64, "VBORw0KGgo=");
    assert.equal(result.dataUrl, "data:image/png;base64,VBORw0KGgo=");
    assert.ok(drawn && drawn.length === 9, "应调用 drawImage 做裁剪绘制");
    // 源裁剪：1000×768 横图居中裁出 512 宽、768 高
    assert.equal(drawn[1], (1000 - 512) / 2);
    assert.equal(drawn[2], 0);
    assert.equal(drawn[3], 512);
    assert.equal(drawn[4], 768);
    assert.equal(drawn[5], 0);
    assert.equal(drawn[6], 0);
    assert.equal(drawn[7], 512);
    assert.equal(drawn[8], 768);

    await assert.rejects(() => mod.imageFileToAvatarPng({ type: "text/plain", size: 10 }), /请选择图片文件/);
    await assert.rejects(() => mod.imageFileToAvatarPng({ type: "image/png", size: 21 * 1024 * 1024 }), /20 MiB/);
    await assert.rejects(() => mod.imageFileToAvatarPng(null), /请选择图片文件/);
  } finally {
    g.document = saved.document;
    g.Image = saved.Image;
    g.FileReader = saved.FileReader;
  }
});
