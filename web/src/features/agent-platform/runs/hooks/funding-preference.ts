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
import { useCallback, useSyncExternalStore } from 'react'

const eventName = 'agent-funding-preference'
const validId = /^[1-9][0-9]{0,18}$/
function subscribe(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(eventName, callback)
  window.addEventListener('focus', callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(eventName, callback)
    window.removeEventListener('focus', callback)
  }
}
export function useFundingPreference(userId: number) {
  const key = `agent-personal-funding:${userId}`
  const read = useCallback(() => {
    if (!Number.isSafeInteger(userId) || userId <= 0) return 'unavailable'
    try {
      const value = window.localStorage.getItem(key)
      if (value === null) return 'missing'
      return validId.test(value) ? value : 'invalid'
    } catch {
      return 'unavailable'
    }
  }, [key, userId])
  const snapshot = useSyncExternalStore(subscribe, read, () => 'unavailable')
  const save = useCallback(
    (value: string, onlyIfMissing = false): boolean => {
      if (
        !Number.isSafeInteger(userId) ||
        userId <= 0 ||
        !validId.test(value)
      ) {
        return false
      }
      let saved = false
      try {
        // Another mounted consumer may have initialized the global choice first.
        // Never overwrite that choice using an older render's missing snapshot.
        if (onlyIfMissing && window.localStorage.getItem(key) !== null) {
          saved = validId.test(read())
        } else {
          window.localStorage.setItem(key, value)
          saved = window.localStorage.getItem(key) === value
        }
      } catch {
        saved = false
      }
      window.dispatchEvent(new Event(eventName))
      return saved
    },
    [key, read, userId]
  )
  return {
    id: validId.test(snapshot) ? snapshot : '',
    state: validId.test(snapshot) ? ('saved' as const) : snapshot,
    save,
  }
}
