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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, type ControllerRenderProps } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  SideDrawerSection,
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { Button } from '@/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from '@/components/ui/combobox'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useDebounce } from '@/hooks/use-debounce'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { accountPasswordSchema } from '@/lib/password-policy'
import { ROLE } from '@/lib/roles'
import { AuthOperationError } from '@/lib/secure-verification'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { createUser, updateUser, getUser, getGroups, searchUsers } from '../api'
import {
  BINDING_FIELDS,
  ERROR_MESSAGES,
  isUserDeleted,
  SUCCESS_MESSAGES,
  USER_STATUS,
} from '../constants'
import {
  userFormSchema,
  type UserFormValues,
  USER_FORM_DEFAULT_VALUES,
  transformFormDataToPayload,
  transformUserToFormDefaults,
} from '../lib'
import type { GeoRegions, User } from '../types'
import { UserQuotaDialog } from './user-quota-dialog'
import { useUsers } from './users-provider'

type UsersMutateDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRow?: User
}

type ParentOption = { value: number | 'previous' | 'next' | 'retry'; label: string }

function parentOption(user: User): ParentOption {
  const name = user.display_name && user.display_name !== user.username
    ? `${user.display_name} (${user.username})`
    : user.username
  return { value: user.id, label: `${name} · #${user.id}` }
}

function ParentAdministratorField(props: {
  field: ControllerRenderProps<UserFormValues, 'parent_user_id'>
  operatorId: number
  target: User | null
  disabled: boolean
}) {
  const { t } = useTranslation()
  const anchor = useComboboxAnchor()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [picked, setPicked] = useState<ParentOption | null>(null)
  const keyword = useDebounce(search.trim(), 250)
  const searching = keyword !== search.trim()
  const targetId = props.target?.id
  const targetSite = props.target?.site_id
  const parentId = props.target?.parent_user_id ?? 0
  // The saved parent may be off-page, disabled, or no longer searchable. Its
  // label is for display only; it does not add that account to the choices.
  const currentParent = useQuery({
    queryKey: ['user-parent-label', props.operatorId, parentId],
    enabled: parentId > 0 && props.field.value === parentId,
    queryFn: async () => {
      const parent = requireServerSuccess(await getUser(parentId)).data
      return parent?.id === parentId ? parentOption(parent) : null
    },
    retry: false,
    gcTime: 0,
    meta: { errorToast: false },
  })
  const candidates = useQuery({
    queryKey: ['user-parent-options', props.operatorId, targetId, targetSite, keyword, page],
    enabled: open && !props.disabled && !searching,
    queryFn: async () => {
      const result = requireServerSuccess(await searchUsers({
        role: String(ROLE.ADMIN), status: String(USER_STATUS.ENABLED), keyword,
        p: page, page_size: 25, sort_by: 'id', sort_order: 'asc',
      })).data
      const options = (result?.items ?? []).filter((user) =>
        Number.isSafeInteger(user.id) && user.id > 0 &&
        user.id !== props.operatorId && user.id !== targetId &&
        user.role === ROLE.ADMIN && user.status === USER_STATUS.ENABLED && !isUserDeleted(user) &&
        user.site_id !== undefined && Number.isSafeInteger(user.site_id) && user.site_id >= 0 &&
        (!targetId || (user.site_id === targetSite && user.parent_user_id !== targetId))
      ).map(parentOption)
      // Use the server's unfiltered count even if this page has no local matches.
      return { options, hasNext: !!result && result.page * result.page_size < result.total }
    },
    retry: false,
    gcTime: 0,
    meta: { errorToast: false },
  })
  const platform: ParentOption = { value: 0, label: t('Platform account') }
  const allowPlatform = !props.target || targetSite === 0
  const options: ParentOption[] = []
  if (allowPlatform && !search.trim()) options.push(platform)
  if (!searching) {
    if (page > 1) options.push({ value: 'previous', label: t('Previous page') })
    if (candidates.isError) options.push({ value: 'retry', label: t('Retry') })
    else if (candidates.data) {
      options.push(...candidates.data.options)
      if (candidates.data.hasNext) options.push({ value: 'next', label: t('Next page') })
    }
  }
  const value = props.field.value
  let selected: ParentOption | null = null
  if (value === 0 && allowPlatform) selected = platform
  else if (picked && picked.value === value) selected = picked
  else if (value && value === parentId) {
    selected = currentParent.data ?? { value, label: t('Parent administrator: #{{id}}', { id: value }) }
  }

  return (
    <FormItem>
      <FormLabel>{t('Parent administrator')}</FormLabel>
      <Combobox<ParentOption>
        items={options}
        value={selected}
        disabled={props.disabled}
        filter={null}
        isItemEqualToValue={(item, choice) => item.value === choice.value}
        open={open}
        inputValue={open ? search : selected?.label ?? ''}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) { setSearch(''); setPage(1) }
        }}
        onInputValueChange={(text, details) => {
          if (details.reason === 'input-change') { setSearch(text); setPage(1) }
        }}
        onValueChange={(choice, details) => {
          if (!choice) return
          if (typeof choice.value !== 'number') {
            details.cancel()
            if (choice.value === 'retry') void candidates.refetch()
            else setPage(page + (choice.value === 'next' ? 1 : -1))
            return
          }
          setPicked(choice)
          props.field.onChange(choice.value)
        }}
      >
        <div ref={anchor}>
          <FormControl>
            <ComboboxInput
              ref={props.field.ref}
              onBlur={props.field.onBlur}
              placeholder={t('Search by username')}
              triggerAriaLabel={t('Open')}
              className='w-full'
              disabled={props.disabled}
            />
          </FormControl>
        </div>
        <ComboboxContent anchor={anchor}>
          {candidates.isError && !searching && <p role='alert' className='px-2 py-1 text-sm'>{t('Failed to search users')}</p>}
          <ComboboxEmpty>{searching || candidates.isFetching ? t('Searching...') : t('No results found')}</ComboboxEmpty>
          <ComboboxList>
            {(option: ParentOption) => <ComboboxItem key={option.value} value={option}>{option.label}</ComboboxItem>}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FormMessage />
    </FormItem>
  )
}

export function UsersMutateDrawer({
  open,
  onOpenChange,
  currentRow,
}: UsersMutateDrawerProps) {
  const { t } = useTranslation()
  const isUpdate = !!currentRow
  const { triggerRefresh, requestVerification, verificationActive } = useUsers()
  const currentUser = useAuthStore((s) => s.auth.user)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [quotaDialogOpen, setQuotaDialogOpen] = useState(false)
  const [loadedUserId, setLoadedUserId] = useState<number | null>(null)
  const [loadedUser, setLoadedUser] = useState<User | null>(null)
  // Fetch groups
  const { data: groupsData } = useQuery({
    queryKey: ['groups', currentUser?.id],
    enabled: open && currentUser?.role === ROLE.SUPER_ADMIN,
    queryFn: async () => requireServerSuccess(await getGroups()),
    staleTime: 5 * 60 * 1000,
  })

  const groups = groupsData?.data || []

  // Static province/city list; a failed fetch leaves the fields without options.
  const { data: regions } = useQuery({
    queryKey: ['geo-regions'],
    queryFn: async (): Promise<GeoRegions> => {
      const response = await fetch('/geo/regions.json')
      if (!response.ok) throw new Error('Failed to load regions')
      return (await response.json()) as GeoRegions
    },
    staleTime: Infinity,
    retry: false,
    meta: { errorToast: false },
  })

  const provinces = regions?.provinces ?? []

  const form = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: USER_FORM_DEFAULT_VALUES,
  })

  // Load existing data when updating
  useEffect(() => {
    let cancelled = false
    setLoadedUserId(null)
    setLoadedUser(null)
    if (open && isUpdate && currentRow) {
      form.reset(USER_FORM_DEFAULT_VALUES)
      // For update, fetch fresh data
      getUser(currentRow.id)
        .then((result) => {
          if (cancelled) return
          if (result.success && result.data) {
            form.reset(transformUserToFormDefaults(result.data))
            setLoadedUser(result.data)
            setLoadedUserId(currentRow.id)
          } else {
            handleServerError(result, t('Failed to load'))
          }
        })
        .catch((error) => {
          if (!cancelled) handleServerError(error, t('Failed to load'))
        })
    } else if (open && !isUpdate) {
      // For create, reset to defaults
      form.reset(USER_FORM_DEFAULT_VALUES)
    }
    return () => {
      cancelled = true
    }
  }, [open, isUpdate, currentRow, form, t])

  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'

  const currentQuotaRaw = form.watch('quota_dollars') || 0
  const selectedProvince = form.watch('province')
  const provinceCities =
    provinces.find((province) => province.name === selectedProvince)?.cities ??
    []
  const isPlatformAdmin = currentUser?.role === ROLE.SUPER_ADMIN
  const isSiteRoot = currentRow?.is_site_root === true

  const onSubmit = async (data: UserFormValues) => {
    if (isUpdate && loadedUserId !== currentRow?.id) return
    if (!isUpdate || data.password) {
      if (!accountPasswordSchema.safeParse(data.password ?? '').success) {
        form.setError('password', {
          type: 'manual',
          message: t('Password must contain between 8 and 128 characters.'),
        })
        return
      }
    }

    setIsSubmitting(true)
    try {
      const payload = transformFormDataToPayload(data, currentRow?.id)
      const selectedParent = data.parent_user_id ?? 0
      const ownershipChanged =
        isUpdate &&
        isPlatformAdmin &&
        !isSiteRoot &&
        selectedParent !== (loadedUser?.parent_user_id ?? 0)
      if (currentUser?.role !== ROLE.SUPER_ADMIN) {
        delete payload.admin_permissions
        delete payload.group
        if (isUpdate) delete payload.parent_user_id
        else payload.parent_user_id = currentUser?.id
      } else if (ownershipChanged) {
        payload.parent_user_id = selectedParent
      }
      // Credential changes, ownership changes and administrator creation retain
      // step-up verification bound to the edited account.
      let proofToken: string | undefined
      if (isUpdate && currentRow) {
        if (payload.password || ownershipChanged) {
          const proof = await requestVerification({
            scope: 'admin.user.update',
            context: { user_id: currentRow.id },
            title: payload.password
              ? t('Verify to update user credentials')
              : t('Verify to change account ownership'),
            description: t(
              'Confirm your identity before changing the account {{username}}.',
              { username: currentRow.username }
            ),
          })
          if (!proof) return
          proofToken = proof.proof_token
        }
      } else if ((payload.role ?? 0) >= ROLE.ADMIN) {
        const proof = await requestVerification({
          scope: 'admin.user.create',
          context: { role: payload.role ?? ROLE.ADMIN },
          title: t('Verify to create administrator'),
          description: t(
            'Confirm your identity before creating an administrator account.'
          ),
        })
        if (!proof) return
        proofToken = proof.proof_token
      }
      const result = isUpdate
        ? await updateUser(
            payload as typeof payload & { id: number },
            proofToken
          )
        : await createUser(payload, proofToken)

      if (result.success) {
        toast.success(
          isUpdate
            ? t(SUCCESS_MESSAGES.USER_UPDATED)
            : t(SUCCESS_MESSAGES.USER_CREATED)
        )
        onOpenChange(false)
        triggerRefresh()
      } else {
        handleServerError(result, t(ERROR_MESSAGES.CREATE_FAILED))
      }
    } catch (error) {
      handleServerError(
        AuthOperationError.from(error),
        t(ERROR_MESSAGES.UNEXPECTED)
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const refreshUserData = async () => {
    if (!currentRow) return
    try {
      const result = requireServerSuccess(await getUser(currentRow.id))
      if (result.success && result.data) {
        form.reset(transformUserToFormDefaults(result.data))
      }
      triggerRefresh()
    } catch (error) {
      handleServerError(error, t('Failed to load'))
    }
  }

  return (
    <>
      <Sheet
        open={open && !verificationActive}
        onOpenChange={(v) => {
          onOpenChange(v)
          if (!v) {
            form.reset()
          }
        }}
      >
        <SheetContent
          className={sideDrawerContentClassName('sm:max-w-[600px]')}
        >
          <SheetHeader className={sideDrawerHeaderClassName()}>
            <SheetTitle>
              {isUpdate ? t('Update') : t('Create')} {t('User')}
            </SheetTitle>
            <SheetDescription>
              {isUpdate
                ? t('Update the user by providing necessary info.')
                : t('Add a new user by providing necessary info.')}
            </SheetDescription>
          </SheetHeader>
          <Form {...form}>
            <form
              id='user-form'
              onSubmit={form.handleSubmit(onSubmit)}
              className={sideDrawerFormClassName()}
            >
              {/* Basic Information */}
              <SideDrawerSection>
                <h3 className='text-sm font-medium'>
                  {t('Basic Information')}
                </h3>

                <FormField
                  control={form.control}
                  name='username'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Username')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder={t('Enter username')}
                          disabled={isUpdate}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!isUpdate && (
                  <FormField
                    control={form.control}
                    name='role'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Role')}</FormLabel>
                        <Select
                          items={[
                            { value: '1', label: t('Common User') },
                            {
                              value: '10',
                              label: t('Organization administrator'),
                            },
                          ]}
                          onValueChange={(value) =>
                            value !== null &&
                            field.onChange(Number.parseInt(value))
                          }
                          value={String(field.value)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t('Select a role')} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                              <SelectItem value='1'>
                                {t('Common User')}
                              </SelectItem>
                              <SelectItem value='10'>
                                {t('Organization administrator')}
                              </SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          {t("Set the user's role (cannot be Root)")}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name='organization_name'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Organization name')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          maxLength={128}
                          placeholder={t(
                            'Company, government agency or department'
                          )}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {isPlatformAdmin && !isSiteRoot && (
                  <FormField
                    control={form.control}
                    name='parent_user_id'
                    render={({ field }) => (
                      <ParentAdministratorField
                        field={field}
                        operatorId={currentUser?.id ?? 0}
                        target={loadedUser ?? currentRow ?? null}
                        disabled={currentRow?.role === ROLE.SUPER_ADMIN}
                      />
                    )}
                  />
                )}
                {!isPlatformAdmin && (
                  <p className='text-muted-foreground text-sm'>
                    {t(
                      'New accounts belong to your organization. You can manage only your subordinate accounts.'
                    )}
                  </p>
                )}

                <FormField
                  control={form.control}
                  name='display_name'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Display Name')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder={t('Enter display name')}
                        />
                      </FormControl>
                      <FormDescription>
                        {t('Leave empty to use username')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='province'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Province')}</FormLabel>
                      <FormControl>
                        <Combobox
                          options={[
                            {
                              value: '__none__',
                              label: t('Unassigned Region'),
                            },
                            ...provinces.map((province) => ({
                              value: province.name,
                              label: province.name,
                            })),
                          ]}
                          onValueChange={(value) => {
                            field.onChange(
                              value === '__none__' || !value ? '' : value
                            )
                            form.setValue('city', '')
                          }}
                          value={field.value || ''}
                          className='w-full'
                          placeholder={t('Select a province')}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='city'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('City')}</FormLabel>
                      <FormControl>
                        <Combobox
                          options={[
                            {
                              value: '__none__',
                              label: t('Unassigned Region'),
                            },
                            ...provinceCities.map((city) => ({
                              value: city.name,
                              label: city.name,
                            })),
                          ]}
                          onValueChange={(value) =>
                            field.onChange(
                              value === '__none__' || !value ? '' : value
                            )
                          }
                          value={field.value || ''}
                          className='w-full'
                          placeholder={t('Select a city')}
                          disabled={!selectedProvince}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='password'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Password')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type='password'
                          placeholder={
                            isUpdate
                              ? t('Leave empty to keep unchanged')
                              : t('Enter password (8–128 characters)')
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SideDrawerSection>

              {/* Group & Quota Settings (Update only) */}
              {isUpdate && (
                <SideDrawerSection>
                  <h3 className='text-sm font-medium'>{t('Group & Quota')}</h3>

                  <FormField
                    control={form.control}
                    name='group'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Group')}</FormLabel>
                        <FormControl>
                          <Combobox
                            options={groups.map((group) => ({
                              value: group,
                              label: group,
                            }))}
                            onValueChange={field.onChange}
                            value={field.value}
                            className='w-full'
                            placeholder={t('Select a group')}
                            disabled={!isPlatformAdmin}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='quota_dollars'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('Remaining Quota ({{currency}})', {
                            currency: currencyLabel,
                          })}
                        </FormLabel>
                        <div className='flex gap-2'>
                          <FormControl>
                            <Input
                              value={
                                tokensOnly
                                  ? String(field.value || 0)
                                  : (field.value || 0).toFixed(6)
                              }
                              readOnly
                              className='flex-1'
                            />
                          </FormControl>
                          <Button
                            type='button'
                            variant='outline'
                            disabled={loadedUserId !== currentRow?.id}
                            onClick={() => setQuotaDialogOpen(true)}
                          >
                            <Pencil className='mr-1 h-4 w-4' />
                            {t(
                              isPlatformAdmin ? 'Adjust Quota' : 'Manage funds'
                            )}
                          </Button>
                        </div>
                        <FormDescription>
                          {formatQuota(parseQuotaFromDollars(field.value || 0))}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='remark'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Remark')}</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            placeholder={t(
                              'Admin notes (only visible to admins)'
                            )}
                            rows={3}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </SideDrawerSection>
              )}

              {/* Binding Information (Read-only) */}
              {isUpdate && (
                <SideDrawerSection>
                  <h3 className='text-sm font-medium'>
                    {t('Binding Information')}
                  </h3>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Third-party account bindings (read-only, managed by user in Security & Access)'
                    )}
                  </p>

                  <div className='flex flex-col gap-3'>
                    {BINDING_FIELDS.map(({ key, label }) => (
                      <div key={key}>
                        <Label className='text-muted-foreground text-xs'>
                          {t(label)}
                        </Label>
                        <Input
                          value={
                            (loadedUser?.[key as keyof User] as string) || '-'
                          }
                          disabled
                          className='mt-1'
                        />
                      </div>
                    ))}
                  </div>
                </SideDrawerSection>
              )}
            </form>
          </Form>
          <SheetFooter className={sideDrawerFooterClassName()}>
            <SheetClose render={<Button variant='outline' />}>
              {t('Close')}
            </SheetClose>
            <Button
              form='user-form'
              type='submit'
              disabled={
                isSubmitting || (isUpdate && loadedUserId !== currentRow?.id)
              }
            >
              {isSubmitting ? t('Saving...') : t('Save changes')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Adjust Quota Dialog */}
      {currentRow && (
        <UserQuotaDialog
          open={quotaDialogOpen}
          onOpenChange={setQuotaDialogOpen}
          userId={currentRow.id}
          currentQuota={parseQuotaFromDollars(currentQuotaRaw || 0)}
          targetEnabled={currentRow.status === USER_STATUS.ENABLED}
          onSuccess={refreshUserData}
        />
      )}
    </>
  )
}
