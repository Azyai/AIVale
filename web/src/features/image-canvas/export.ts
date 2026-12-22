import type { QueryClient } from '@tanstack/react-query'
import { t } from 'i18next'

import { imageQuery } from './cloud'
import { material, type CanvasItem } from './document'

export function exportBounds(items: CanvasItem[]) {
  if (!items.length) throw new Error(t('Could not export the canvas.'))
  const left = Math.min(...items.map((item) => item.x))
  const top = Math.min(...items.map((item) => item.y))
  const width = Math.max(...items.map((item) => item.x + item.width)) - left
  const height = Math.max(...items.map((item) => item.y + item.height)) - top
  // Only rasterize the content bounds. Limit memory even for a widely scattered board.
  const scale = Math.min(3, 4096 / Math.max(width, height))
  return {
    left,
    top,
    scale,
    width: Math.ceil(width * scale),
    height: Math.ceil(height * scale),
  }
}

function drawNote(
  ctx: CanvasRenderingContext2D,
  item: CanvasItem,
  text: string
) {
  ctx.save()
  ctx.translate(item.x, item.y)
  ctx.fillStyle = item.content.kind === 'note' ? '#fff2ad' : '#efecff'
  ctx.fillRect(0, 0, item.width, item.height)
  ctx.beginPath()
  ctx.rect(0, 0, item.width, item.height)
  ctx.clip()
  ctx.font =
    '18px "Public Sans Variable", "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillStyle = '#4b3720'
  let y = 38
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const glyph of paragraph) {
      if (y > item.height + 18) break
      if (line && ctx.measureText(line + glyph).width > item.width - 36) {
        ctx.fillText(line, 18, y)
        line = ''
        y += 28
      }
      line += glyph
    }
    ctx.fillText(line, 18, y)
    y += 28
  }
  ctx.restore()
}

export async function exportCanvas(
  client: QueryClient,
  userId: number,
  items: CanvasItem[]
): Promise<Blob> {
  const bounds = exportBounds(items)
  const canvas = document.createElement('canvas')
  canvas.width = bounds.width
  canvas.height = bounds.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(t('Could not export the canvas.'))
  ctx.scale(bounds.scale, bounds.scale)
  ctx.translate(-bounds.left, -bounds.top)
  for (const item of items) {
    const content = material(item.content)
    if (!content) {
      if (item.content.kind === 'node') {
        drawNote(ctx, item, item.content.step.prompt || item.content.step.model)
      }
      continue
    }
    if (content.kind !== 'image') {
      drawNote(
        ctx,
        item,
        content.kind === 'video'
          ? `▶ ${content.model}\n${content.prompt}`
          : content.text
      )
      continue
    }
    const blob = await client.fetchQuery(imageQuery(userId, content.asset))
    const bitmap = await createImageBitmap(blob)
    try {
      const scale = Math.min(
        item.width / bitmap.width,
        item.height / bitmap.height
      )
      const w = bitmap.width * scale,
        h = bitmap.height * scale
      ctx.drawImage(
        bitmap,
        item.x + (item.width - w) / 2,
        item.y + (item.height - h) / 2,
        w,
        h
      )
    } finally {
      bitmap.close()
    }
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error(t('Could not export the canvas.')))
    }, 'image/png')
  )
}
