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

import { workspaceIdSchema } from '../lib/workspace-read-transport'

const utf8 = new TextEncoder()
const integer = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const validText = (text: string, bytes: number) =>
  !/[\uD800-\uDFFF]/u.test(text) && utf8.encode(text).length <= bytes
const name = z
  .string()
  .refine(
    (value) =>
      value.trim() !== '' &&
      [...value].length <= 128 &&
      validText(value, 512) &&
      !/\p{Cc}/u.test(value)
  )
export const credentialKinds = [
  'api_key',
  'bearer',
  'oauth',
  'webhook_hmac',
] as const
export const credentialStatuses = ['active', 'revoked', 'expired'] as const
export const credentialKindLabels = {
  api_key: 'API key',
  bearer: 'Bearer token',
  oauth: 'OAuth token (stored only)',
  webhook_hmac: 'Webhook HMAC',
} as const
export const credentialStatusLabels = {
  active: 'Active',
  revoked: 'Revoked',
  expired: 'Expired',
} as const
const host = z
  .string()
  .min(3)
  .max(253)
  .refine(
    (value) =>
      value.includes('.') &&
      value
        .split('.')
        .every(
          (label) =>
            label.length <= 63 &&
            /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
        )
  )
export const credentialHostsSchema = z
  .array(host)
  .min(1)
  .max(16)
  .transform((hosts) =>
    [...new Set(hosts.map((value) => value.toLowerCase()))].sort()
  )
export const credentialSecretSchema = z
  .string()
  .refine(
    (value) =>
      value.trim() !== '' &&
      value.replaceAll(/[*•\s]/g, '') !== '' &&
      validText(value, 12000) &&
      !/\p{Cc}/u.test(value)
  )
export const credentialReasonSchema = z
  .string()
  .refine(
    (value) =>
      value.trim() !== '' && !value.includes('\0') && validText(value, 1024)
  )
export const credentialMetadataSchema = z.strictObject({
  id: workspaceIdSchema,
  name,
  kind: z.enum(credentialKinds),
  status: z.enum(credentialStatuses),
  display_hint: z.literal('********'),
  revision: integer,
  secret_version: integer,
  allowed_hosts: z
    .array(host)
    .min(1)
    .max(16)
    .refine(
      (hosts) =>
        new Set(hosts).size === hosts.length &&
        hosts.every((value) => value === value.toLowerCase())
    ),
  expires_at: integer.nullable(),
  last_used_at: integer.nullable(),
  created_at: integer,
  updated_at: integer,
})
export const credentialRevokeSchema = credentialMetadataSchema.extend({
  affected_connections: z.array(workspaceIdSchema),
})
export const credentialPageSchema = z.strictObject({
  items: z.array(credentialMetadataSchema).max(100),
  total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  page: integer.max(1000000),
  page_size: integer.max(100),
})
export const credentialCreateSchema = z.strictObject({
  name: name.transform((value) => value.trim()),
  kind: z.enum(credentialKinds),
  secret: credentialSecretSchema,
  allowed_hosts: credentialHostsSchema,
  expires_at: integer.refine((value) => value > Date.now()).optional(),
})
export const credentialChangeSchemas = {
  edit: z.strictObject({
    expected_revision: integer,
    name: name.transform((value) => value.trim()),
    allowed_hosts: credentialHostsSchema,
  }),
  rotate: z.strictObject({
    expected_revision: integer,
    new_secret: credentialSecretSchema,
    reason: credentialReasonSchema,
  }),
  revoke: z.strictObject({
    expected_revision: integer,
    reason: credentialReasonSchema,
  }),
}
export const credentialSearchSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000000).catch(1),
  page_size: z.coerce.number().int().min(1).max(100).catch(20),
  type: z.enum(['', ...credentialKinds]).catch(''),
  status: z.enum(['', ...credentialStatuses]).catch(''),
})
export type Credential = z.infer<typeof credentialMetadataSchema>
export type CredentialPage = z.infer<typeof credentialPageSchema>
export type CredentialSearch = z.infer<typeof credentialSearchSchema>
export type CredentialCreate = z.infer<typeof credentialCreateSchema>
export type CredentialAction = keyof typeof credentialChangeSchemas
