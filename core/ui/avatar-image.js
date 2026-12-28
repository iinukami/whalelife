/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

/** 角色头像默认输出尺寸（与酒馆角色卡默认头像一致）。 */
export const AVATAR_WIDTH = 512;
export const AVATAR_HEIGHT = 768;
export const MAX_AVATAR_INPUT_BYTES = 20 * 1024 * 1024;

/**
 * 把任意比例的图片居中裁剪成目标比例的源矩形（cover）：短边铺满，多出的部分居中裁掉。
 */
export function coverCrop(width, height, targetWidth = AVATAR_WIDTH, targetHeight = AVATAR_HEIGHT) {
  if (!(width > 0) || !(height > 0) || !(targetWidth > 0) || !(targetHeight > 0)) {
    throw new Error("图片尺寸无效");
  }
  const targetRatio = targetWidth / targetHeight;
  const sourceRatio = width / height;
  let sw, sh, sx, sy;
  if (sourceRatio > targetRatio) {
    sh = height;
    sw = height * targetRatio;
    sx = (width - sw) / 2;
    sy = 0;
  } else {
    sw = width;
    sh = width / targetRatio;
    sx = 0;
    sy = (height - sh) / 2;
  }
  return { sx, sy, sw, sh };
}

function readFileDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取这张图片，请换成 JPG / PNG / WebP / GIF 等常见格式"));
    img.src = dataUrl;
  });
}

/** 把用户选的常见图片格式（JPG/PNG/WebP/GIF/BMP…）在浏览器内转成 512×768 PNG。 */
export async function imageFileToAvatarPng(file, targetWidth = AVATAR_WIDTH, targetHeight = AVATAR_HEIGHT) {
  if (!file) throw new Error("请选择图片文件");
  if (typeof file.type === "string" && file.type && !file.type.startsWith("image/")) {
    throw new Error("请选择图片文件（支持 JPG / PNG / WebP / GIF 等常见格式）");
  }
  if (Number(file.size) > MAX_AVATAR_INPUT_BYTES) throw new Error("图片文件不能超过 20 MiB");
  const dataUrl = await readFileDataUrl(file);
  const img = await loadImage(dataUrl);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) throw new Error("无法读取图片尺寸");
  const crop = coverCrop(width, height, targetWidth, targetHeight);
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持图片转换");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, targetWidth, targetHeight);
  const out = canvas.toDataURL("image/png");
  const comma = out.indexOf(",");
  if (!out.startsWith("data:image/png;base64,") || comma < 0) throw new Error("图片转 PNG 失败");
  return { dataUrl: out, base64: out.slice(comma + 1), width: targetWidth, height: targetHeight };
}
