/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

/** 角色头像默认输出尺寸（与经典版 / 酒馆默认头像一致）。 */
export const AVATAR_WIDTH = 512
export const AVATAR_HEIGHT = 768
export const MAX_AVATAR_INPUT_BYTES = 20 * 1024 * 1024
export const DEFAULT_PERSONA_AVATAR = '/ui/default-avatar.png'

export interface PersonaAvatarInfo {
  src: string
  isDefault: boolean
  name: string
}

/** 把任意比例的图片居中裁剪成目标比例的源矩形（cover）：短边铺满，多出的部分居中裁掉。 */
export function coverCrop(width: number, height: number, targetWidth = AVATAR_WIDTH, targetHeight = AVATAR_HEIGHT) {
  if (!(width > 0) || !(height > 0) || !(targetWidth > 0) || !(targetHeight > 0)) {
    throw new Error('图片尺寸无效')
  }
  const targetRatio = targetWidth / targetHeight
  const sourceRatio = width / height
  let sw: number, sh: number, sx: number, sy: number
  if (sourceRatio > targetRatio) {
    sh = height
    sw = height * targetRatio
    sx = (width - sw) / 2
    sy = 0
  } else {
    sw = width
    sh = width / targetRatio
    sx = 0
    sy = (height - sh) / 2
  }
  return { sx, sy, sw, sh }
}

function readFileDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法读取这张图片，请换成 JPG / PNG / WebP / GIF 等常见格式'))
    img.src = dataUrl
  })
}

/** 把用户选的常见图片格式（JPG/PNG/WebP/GIF/BMP…）在浏览器内转成 512×768 PNG。 */
export async function imageFileToAvatarPng(file: Blob, targetWidth = AVATAR_WIDTH, targetHeight = AVATAR_HEIGHT) {
  if (!file) throw new Error('请选择图片文件')
  if (typeof file.type === 'string' && file.type && !file.type.startsWith('image/')) {
    throw new Error('请选择图片文件（支持 JPG / PNG / WebP / GIF 等常见格式）')
  }
  if (Number(file.size) > MAX_AVATAR_INPUT_BYTES) throw new Error('图片文件不能超过 20 MiB')
  const dataUrl = await readFileDataUrl(file)
  const img = await loadImage(dataUrl)
  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (!width || !height) throw new Error('无法读取图片尺寸')
  const crop = coverCrop(width, height, targetWidth, targetHeight)
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持图片转换')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, targetWidth, targetHeight)
  const out = canvas.toDataURL('image/png')
  const comma = out.indexOf(',')
  if (!out.startsWith('data:image/png;base64,') || comma < 0) throw new Error('图片转 PNG 失败')
  return { dataUrl: out, base64: out.slice(comma + 1), width: targetWidth, height: targetHeight }
}

export function avatarDataUrl(base64: string): string {
  return 'data:image/png;base64,' + base64
}

/**
 * 解析人格头像地址（与经典版保持一致）：
 * - 有 personaId 时只认该 ID（找不到即默认头像，不再按同名猜测）；
 * - 没有 personaId 但有 personaName 时，仅在同名人格唯一时采用；
 * - 两者都没有且 activeFallback 为真时（聊天页头、思考中），才使用当前聊天人格；
 * - 其余旧历史消息缺少人格信息时使用默认头像。
 */
export function resolvePersonaAvatar(
  personas: readonly any[],
  options: {
    personaId?: string
    personaName?: string
    activeFallback?: boolean
    activePersona?: string
    statusPersona?: string
    statusPersonaName?: string
  } = {},
): PersonaAvatarInfo {
  const list = Array.isArray(personas) ? personas : []
  const hasId = typeof options.personaId === 'string' && options.personaId.trim() !== ''
  const hasName = typeof options.personaName === 'string' && options.personaName.trim() !== ''
  let persona: any
  if (hasId) {
    persona = list.find((item) => item?.id === options.personaId)
  } else if (hasName) {
    const matches = list.filter((item) => item?.name === options.personaName)
    if (matches.length === 1) persona = matches[0]
  } else if (options.activeFallback) {
    persona = list.find((item) => item?.id === options.statusPersona)
      ?? list.find((item) => item?.id === options.activePersona)
  }
  const avatar = typeof persona?.avatar === 'string' && persona.avatar ? persona.avatar : ''
  return {
    src: avatar || DEFAULT_PERSONA_AVATAR,
    isDefault: !avatar,
    name: persona?.name || options.personaName || options.statusPersonaName || '助手',
  }
}
