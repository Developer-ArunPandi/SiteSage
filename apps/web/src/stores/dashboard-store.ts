import type { AuditStatus } from '@sitesage/shared';
import { create } from 'zustand';

export type AuditStatusFilter = AuditStatus | 'all';

interface DashboardStoreState {
  search: string;
  statusFilter: AuditStatusFilter;
  page: number;
  setSearch: (search: string) => void;
  setStatusFilter: (statusFilter: AuditStatusFilter) => void;
  setPage: (page: number) => void;
  resetFilters: () => void;
}

export const useDashboardStore = create<DashboardStoreState>((set) => ({
  search: '',
  statusFilter: 'all',
  page: 1,
  setSearch: (search) => set({ search, page: 1 }),
  setStatusFilter: (statusFilter) => set({ statusFilter, page: 1 }),
  setPage: (page) => set({ page: Math.max(1, page) }),
  resetFilters: () => set({ search: '', statusFilter: 'all', page: 1 }),
}));
