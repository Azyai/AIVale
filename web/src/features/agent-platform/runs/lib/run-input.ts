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
import { runInputSchema } from '../schemas'

// Compare decimal values as digits and a power of ten, including equivalent
// spellings such as 0.1, 0.10 and 1e-1, without binary floating-point rounding.
function decimalIdentity(value: string): string {
  const [coefficient, exponent = '0'] = value.toLowerCase().split('e')
  const [integer, fraction = ''] = coefficient.replace('-', '').split('.')
  const digits = (integer + fraction).replace(/^0+/, '')
  const significant = digits.replace(/0+$/, '')
  if (!significant) return '0'
  const power =
    Number(exponent) - fraction.length + digits.length - significant.length
  const sign = coefficient.startsWith('-') ? '-' : ''
  return `${sign}${significant}e${power}`
}

// JSON.parse validates syntax first. This bounded scan then checks the raw
// keys and number tokens before their original spellings can be discarded.
class RunInputScanner {
  private offset = 0
  private nodes = 0

  constructor(private readonly raw: string) {}

  scanValue(depth = 0): void {
    if (depth > 16 || ++this.nodes > 4096) throw new Error('Invalid run input')
    this.whitespace()
    const opening = this.raw[this.offset]
    if (opening === '"') {
      this.string()
      return
    }
    if (opening === '{' || opening === '[') {
      this.offset++
      const closing = opening === '{' ? '}' : ']'
      const keys = new Set<string>()
      this.whitespace()
      while (this.raw[this.offset] !== closing) {
        if (opening === '{') {
          const key = this.string()
          if (keys.has(key)) throw new Error('Invalid run input')
          keys.add(key)
          this.whitespace()
          this.offset++ // Colon; syntax was checked by JSON.parse.
        }
        this.scanValue(depth + 1)
        this.whitespace()
        if (this.raw[this.offset] === closing) break
        this.offset++ // Comma.
        this.whitespace()
      }
      this.offset++
      return
    }
    const start = this.offset
    while (
      this.offset < this.raw.length &&
      !/[\s,\]}]/.test(this.raw[this.offset])
    ) {
      this.offset++
    }
    const token = this.raw.slice(start, this.offset)
    if (token === 'true' || token === 'false' || token === 'null') return
    const number = Number(token)
    const exponent = Number(token.toLowerCase().split('e')[1] ?? '0')
    if (
      token.length > 128 ||
      exponent < -308 ||
      exponent > 308 ||
      !Number.isFinite(number) ||
      (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
      decimalIdentity(token) !== decimalIdentity(String(number))
    ) {
      throw new Error('Invalid run input')
    }
  }

  private whitespace(): void {
    while (/[\t\n\r ]/.test(this.raw[this.offset] ?? '')) this.offset++
  }

  private string(): string {
    const start = this.offset++
    while (this.raw[this.offset] !== '"') {
      if (this.raw[this.offset] === '\\') this.offset++
      this.offset++
    }
    this.offset++
    return JSON.parse(this.raw.slice(start, this.offset)) as string
  }
}

/** Reject input that JSON parsing and serialization would silently change. */
export function parseRunInput(
  value: string
): Record<string, unknown> | undefined {
  if (new TextEncoder().encode(value).length > 32768) return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    new RunInputScanner(value).scanValue()
    const result = runInputSchema.safeParse(parsed)
    if (
      !result.success ||
      JSON.stringify(parsed) !== JSON.stringify(result.data)
    ) {
      return undefined
    }
    return result.data
  } catch {
    return undefined
  }
}

/** Text uses the same object contract, byte limit and schema as JSON input. */
export function parseRunSubmission(value: string, format: 'text' | 'json') {
  if (format === 'json') return parseRunInput(value)
  if (!value.trim()) return undefined
  return parseRunInput(JSON.stringify({ text: value }))
}
