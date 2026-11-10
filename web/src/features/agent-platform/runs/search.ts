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
import { z } from 'zod'

import {
  runIdSchema,
  runListSearchSchema,
  runModeSchema,
  runStatusSchema,
  type RunListSearch,
} from './schemas'

const timeFilter = z.coerce
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .optional()
  .catch(undefined)
export const DEFAULT_RUN_SEARCH: RunListSearch = {
  page: 1,
  page_size: 20,
  sort: 'created_at:desc,id:desc',
}

// URL input can be incomplete or malformed; the HTTP client remains strict.
export const runRouteSearchSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).catch(1),
    page_size: z.coerce.number().int().min(1).max(100).catch(20),
    sort: runListSearchSchema.shape.sort.catch('created_at:desc,id:desc'),
    status: runStatusSchema.optional().catch(undefined),
    mode: runModeSchema.optional().catch(undefined),
    agent_id: runIdSchema.optional().catch(undefined),
    user_id: runIdSchema.optional().catch(undefined),
    from: timeFilter,
    to: timeFilter,
  })
  .transform((search): RunListSearch => {
    if (
      search.from !== undefined &&
      search.to !== undefined &&
      search.from > search.to
    ) {
      return { ...search, from: undefined, to: undefined }
    }
    return search
  })
