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

import { workspaceIdSchema } from '@/features/agent-platform/business-hall'

export const businessIdSchema = workspaceIdSchema.refine(
  (value) => value === value.trim()
)

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const taskStatusSchema = z.enum([
  'draft',
  'open',
  'assigned',
  'in_progress',
  'submitted',
  'accepted',
  'cancelled',
])
export const taskActionSchema = z.enum([
  'edit',
  'publish',
  'apply',
  'withdraw',
  'assign',
  'start',
  'deliver',
  'reject',
  'accept',
  'cancel',
])
export const taskKindSchema = z.enum(['task', 'bounty'])
const encoder = new TextEncoder()

export function isBusinessText(value: string, maxBytes: number): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (
      (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
      code === 127 ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      return false
    }
  }
  return encoder.encode(value).length <= maxBytes
}

const text = (max: number) =>
  z.string().refine((value) => isBusinessText(value, max))
export const taskSchema = z.object({
  id: businessIdSchema,
  workspace_id: businessIdSchema,
  creator_user_id: businessIdSchema,
  assignee_user_id: businessIdSchema.nullable(),
  kind: taskKindSchema,
  title: text(640)
    .min(1)
    .refine((value) => [...value].length <= 160),
  description: text(16384).min(1),
  acceptance_criteria: text(8192).min(1),
  reward_note: text(1024),
  cancellation_reason: text(2048),
  deadline_at: integer,
  application_deadline_at: integer,
  status: taskStatusSchema,
  revision: integer.min(1),
  created_at: integer,
  updated_at: integer,
})
export const applicationSchema = z.object({
  id: businessIdSchema,
  task_id: businessIdSchema,
  user_id: businessIdSchema,
  note: text(2048),
  status: z.enum(['active', 'withdrawn', 'selected', 'not_selected']),
  created_at: integer,
  updated_at: integer,
})
export const deliverySchema = z.object({
  id: businessIdSchema,
  task_id: businessIdSchema,
  user_id: businessIdSchema,
  version: integer.min(1),
  content: text(32768).min(1),
  run_id: businessIdSchema.nullable(),
  review_note: text(2048),
  status: z.enum(['submitted', 'rejected', 'accepted']),
  created_at: integer,
  reviewed_at: integer,
})
export const eventSchema = z.object({
  id: businessIdSchema,
  task_id: businessIdSchema,
  actor_user_id: businessIdSchema,
  operation: z.string().max(64),
  previous_status: z.union([taskStatusSchema, z.literal('')]),
  status: taskStatusSchema,
  revision: integer.min(1),
  created_at: integer,
})
export const taskDetailSchema = z.object({
  task: taskSchema,
  applications: z.array(applicationSchema),
  deliveries: z.array(deliverySchema),
  events: z.array(eventSchema),
  allowed_actions: z.array(taskActionSchema),
})
export const taskPageSchema = z
  .object({
    items: z.array(taskSchema).max(100),
    total: integer,
    page: integer.min(1),
    page_size: integer.min(1).max(100),
  })
  .refine(
    (page) =>
      page.items.length <= Math.min(page.total, page.page_size) &&
      new Set(page.items.map((task) => task.id)).size === page.items.length
  )

export const receiptSchema = z.object({
  task_id: businessIdSchema,
  revision: integer.min(1),
  operation: z.enum(['create', ...taskActionSchema.options]),
  application_id: businessIdSchema.optional(),
  delivery_id: businessIdSchema.optional(),
})
export const taskFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Enter a task title')
      .refine(
        (value) => [...value].length <= 160 && isBusinessText(value, 640),
        'Use a title of at most 160 characters'
      ),
    description: z
      .string()
      .trim()
      .min(1, 'Describe the task goal')
      .refine(
        (value) => isBusinessText(value, 16384),
        'Task goal is too long or contains unsupported characters'
      ),
    acceptance_criteria: z
      .string()
      .trim()
      .min(1, 'Define the acceptance criteria')
      .refine(
        (value) => isBusinessText(value, 8192),
        'Acceptance criteria are too long or contain unsupported characters'
      ),
    reward_note: z
      .string()
      .trim()
      .refine(
        (value) => isBusinessText(value, 1024),
        'Contribution note is too long or contains unsupported characters'
      ),
    deadline: z.string(),
    application_deadline: z.string(),
  })
  .superRefine((values, context) => {
    for (const field of ['deadline', 'application_deadline'] as const) {
      if (
        values[field] &&
        (!Number.isFinite(Date.parse(values[field])) ||
          Date.parse(values[field]) <= Date.now())
      ) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'Choose a future date and time',
        })
      }
    }
    if (
      values.deadline &&
      values.application_deadline &&
      Date.parse(values.application_deadline) > Date.parse(values.deadline)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['application_deadline'],
        message: 'Applications must close before the task deadline',
      })
    }
  })
export const actionFormSchema = z.object({
  text: z.string(),
  run_id: z
    .string()
    .refine(
      (value) => value === '' || businessIdSchema.safeParse(value).success,
      'Enter a valid Run ID'
    ),
})

export type BusinessTask = z.infer<typeof taskSchema>
export type BusinessTaskDetail = z.infer<typeof taskDetailSchema>
export type BusinessTaskPage = z.infer<typeof taskPageSchema>
export type TaskAction = z.infer<typeof taskActionSchema>
export type TaskKind = z.infer<typeof taskKindSchema>
export type TaskStatus = z.infer<typeof taskStatusSchema>
export type TaskReceipt = z.infer<typeof receiptSchema>
export type TaskFormValues = z.infer<typeof taskFormSchema>
export type TaskSearch = {
  page: number
  page_size: number
  q: string
  status: TaskStatus | ''
  kind?: TaskKind
  mine: 'all' | 'created' | 'assigned' | 'applied'
}
export type TaskWrite = {
  operation: 'create' | TaskAction
  taskId?: string
  body: Record<string, unknown>
  key: string
}
