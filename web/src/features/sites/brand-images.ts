/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { BrandImageKind } from './types'

export type ImageSelectionError = 'format' | 'size' | 'dimensions' | 'unreadable'

/** Local preflight only. The server checks both the upload and the re-encoded result. */
export async function checkBrandImage(file: File): Promise<ImageSelectionError | undefined> {
  if (file.size > 2 * 1024 * 1024) return 'size'
  if (file.type && !['image/png', 'image/jpeg'].includes(file.type)) return 'format'
  let url: string | undefined
  try {
    const header = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => header[i] === v)
    const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255
    if (!png && !jpeg) return 'format'
    const image = new Image()
    url = URL.createObjectURL(file)
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) return 'unreadable'
    if (width > 4096 || height > 4096 || width * height > 4_000_000) return 'dimensions'
  } catch {
    return 'unreadable'
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}

type PublishedImage = { src?: string; version?: string }

/** Never send the session client to an external URL or use the main Host for a tenant asset. */
export function publishedBrandImage(path: string, kind: BrandImageKind, targetDomain?: string): PublishedImage {
  if (!path || /[\\\p{Cc}]/u.test(path) || path.startsWith('//')) return {}
  if (path.startsWith('/api/site-assets/')) {
    const match = /^\/api\/site-assets\/(logo|favicon|login_media)\/([\w-]+)$/.exec(path)
    if (!match || match[1] !== kind) return {}
    return targetDomain ? { version: match[2] } : { src: path }
  }
  if (path.startsWith('/')) {
    return { src: targetDomain ? `https://${targetDomain}${path}` : path }
  }
  try {
    const url = new URL(path)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return { src: path }
  } catch {
    // An unpreviewable legacy value can still be kept, removed or replaced.
  }
  return {}
}
