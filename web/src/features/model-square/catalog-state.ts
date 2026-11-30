import { useNavigate, useSearch } from '@tanstack/react-router'
import { create } from 'zustand'

import { MODEL_DOMAINS, type ModelDomain, type ModelTask } from './catalog'

type ModelCatalogSearch = { domain?: ModelDomain }

export function validateModelCatalogSearch(
  search: Record<string, unknown>
): ModelCatalogSearch {
  return typeof search.domain === 'string' &&
    Object.hasOwn(MODEL_DOMAINS, search.domain)
    ? { domain: search.domain as ModelDomain }
    : { domain: undefined }
}

export function useModelLibraryDomain() {
  const domain = useSearch({ strict: false, select: (search) => search.domain })
  const navigate = useNavigate()

  return {
    domain: domain ?? ('all' as const),
    setDomain(next: ModelDomain | 'all') {
      useModelLibraryCatalog.getState().setPage(0)
      void navigate({
        to: '/products/model-library/catalog',
        search: next === 'all' ? {} : { domain: next },
        resetScroll: false,
      })
    },
  }
}

type CatalogSort = 'catalog' | 'name' | 'input-length'

type CatalogFilters = {
  task: ModelTask | 'all'
  provider: string
  query: string
  sort: CatalogSort
  page: number
}

const initialFilters: CatalogFilters = {
  task: 'all',
  provider: 'all',
  query: '',
  sort: 'catalog',
  page: 0,
}

type ModelCatalogState = CatalogFilters & {
  setTask: (task: ModelTask | 'all') => void
  setProvider: (provider: string) => void
  setQuery: (query: string) => void
  setSort: (sort: CatalogSort) => void
  setPage: (page: number) => void
  clearFilters: () => void
}

export const useModelLibraryCatalog = create<ModelCatalogState>((set) => ({
  ...initialFilters,
  setTask: (task) => set({ task, page: 0 }),
  setProvider: (provider) => set({ provider, page: 0 }),
  setQuery: (query) => set({ query, page: 0 }),
  setSort: (sort) => set({ sort, page: 0 }),
  setPage: (page) => set({ page }),
  clearFilters: () => set(initialFilters),
}))
