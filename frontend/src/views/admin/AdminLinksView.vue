<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import ConfirmModal from '@/components/common/ConfirmModal.vue';
import { api } from '@/api/client';
import { useToast } from '@/composables/useAppState';
import type { AdminLinkItem, PaginatedResponse } from '@/types/api';

type StatusFilter = 'all' | 'active' | 'paused' | 'expired' | 'limit_reached';
type SortBy = 'id' | 'hits' | 'date' | 'last_visit';
type SortDir = 'asc' | 'desc';

const { success, error: toastError } = useToast();

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '正常' },
  { value: 'paused', label: '已暂停' },
  { value: 'expired', label: '已过期' },
  { value: 'limit_reached', label: '已达上限' },
];

const PAGE_SIZES = [10, 20, 50];

const filters = reactive<{
  q: string;
  status: StatusFilter;
  sortBy: SortBy;
  sortDir: SortDir;
  page: number;
  pageSize: number;
}>({
  q: '',
  status: 'all',
  sortBy: 'date',
  sortDir: 'desc',
  page: 1,
  pageSize: 10,
});

const result = ref<PaginatedResponse<AdminLinkItem> | null>(null);
const loading = ref(false);
const loadError = ref('');

const deleteTarget = ref<AdminLinkItem | null>(null);
const deleting = ref(false);
const togglingId = ref<number | null>(null);
const copiedId = ref<number | null>(null);

const items = computed(() => result.value?.items ?? []);
const total = computed(() => result.value?.total ?? 0);
const totalPages = computed(() => Math.max(result.value?.totalPages ?? 1, 1));
const page = computed(() => result.value?.page ?? filters.page);

const pageNumbers = computed(() => {
  const last = totalPages.value;
  const current = page.value;
  const span = 5;
  let start = Math.max(1, current - Math.floor(span / 2));
  const end = Math.min(last, start + span - 1);
  start = Math.max(1, end - span + 1);
  const list: number[] = [];
  for (let i = start; i <= end; i += 1) list.push(i);
  return list;
});

function ariaSort(key: SortBy): 'ascending' | 'descending' | 'none' {
  if (filters.sortBy !== key) return 'none';
  return filters.sortDir === 'asc' ? 'ascending' : 'descending';
}

function toggleSort(key: SortBy): void {
  if (filters.sortBy === key) {
    filters.sortDir = filters.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    filters.sortBy = key;
    filters.sortDir = 'desc';
  }
  filters.page = 1;
  void loadLinks();
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

function formatDate(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ').slice(0, 10);
}

function formatDateTime(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ').slice(0, 19);
}

function statusInfo(item: AdminLinkItem): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } {
  if (item.effectiveStatus === 'expired') return { label: '已过期', tone: 'danger' };
  if (item.effectiveStatus === 'limit_reached') return { label: '已达上限', tone: 'danger' };
  if (item.effectiveStatus === 'paused' || item.status === 'paused') return { label: '已暂停', tone: 'warning' };
  return { label: '正常', tone: 'success' };
}

function limitText(item: AdminLinkItem): string {
  const parts: string[] = [];
  parts.push(item.maxHits === null ? '不限点击' : `上限 ${item.maxHits}`);
  if (item.expiresAt) parts.push(`到期 ${formatDateTime(item.expiresAt)}`);
  if (item.hasPassword) parts.push('密码保护');
  return parts.join(' · ');
}

function ownerText(item: AdminLinkItem): string {
  if (item.ownerLabel) return item.ownerLabel;
  return item.ownerUserId ? `用户 #${item.ownerUserId}` : '历史链接';
}

function truncateUrl(value: string, max = 64): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}...`;
}

async function loadLinks(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    result.value = await api.getAdminLinks({
      q: filters.q.trim() || undefined,
      status: filters.status,
      sortBy: filters.sortBy,
      sortDir: filters.sortDir,
      page: filters.page,
      pageSize: filters.pageSize,
    });
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载链接列表失败';
  } finally {
    loading.value = false;
  }
}

let searchTimer: number | null = null;

function onSearchInput(): void {
  if (searchTimer !== null) {
    window.clearTimeout(searchTimer);
  }
  searchTimer = window.setTimeout(() => {
    searchTimer = null;
    filters.page = 1;
    void loadLinks();
  }, 320);
}

function setStatus(value: StatusFilter): void {
  if (filters.status === value) return;
  filters.status = value;
  filters.page = 1;
  void loadLinks();
}

function applySearch(): void {
  if (searchTimer !== null) {
    window.clearTimeout(searchTimer);
    searchTimer = null;
  }
  filters.page = 1;
  void loadLinks();
}

function goToPage(next: number): void {
  const target = Math.min(Math.max(next, 1), totalPages.value);
  if (target === filters.page) return;
  filters.page = target;
  void loadLinks();
}

function changePageSize(): void {
  filters.page = 1;
  void loadLinks();
}

function togglePause(item: AdminLinkItem): void {
  if (togglingId.value !== null) return;
  togglingId.value = item.id;
  const nextStatus = item.status === 'paused' ? 'active' : 'paused';
  api
    .toggleAdminLink(item.id)
    .then((res) => {
      success(res.message || (nextStatus === 'paused' ? '链接已暂停' : '链接已恢复'));
      return loadLinks();
    })
    .catch((err) => {
      toastError(err instanceof Error ? err.message : '更新链接状态失败');
    })
    .finally(() => {
      togglingId.value = null;
    });
}

function askDelete(item: AdminLinkItem): void {
  deleteTarget.value = item;
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value || deleting.value) return;
  const target = deleteTarget.value;
  deleting.value = true;
  try {
    await api.deleteAdminLink(target.id);
    success('链接已删除');
    deleteTarget.value = null;
    if (items.value.length === 1 && filters.page > 1) {
      filters.page -= 1;
    }
    await loadLinks();
  } catch (err) {
    toastError(err instanceof Error ? err.message : '删除链接失败');
  } finally {
    deleting.value = false;
  }
}

async function copyShortUrl(item: AdminLinkItem): Promise<void> {
  try {
    await navigator.clipboard.writeText(item.shortUrl);
  } catch {
    // Clipboard may be unavailable in insecure contexts; still acknowledge text selection.
  }
  copiedId.value = item.id;
  window.setTimeout(() => {
    if (copiedId.value === item.id) copiedId.value = null;
  }, 1600);
}

onMounted(() => {
  void loadLinks();
});
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">链接管理</h1>
          <p class="ak-hint">共 {{ formatNumber(total) }} 条链接</p>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="loadLinks">
          <i class="ak-ico ak-ico-refresh is-sm" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <section class="ak-filter-card" aria-label="链接筛选">
      <div class="ak-filter-row">
        <label class="ak-search">
          <span class="ak-search-icon" aria-hidden="true"><i class="ak-ico ak-ico-search"></i></span>
          <input
            v-model="filters.q"
            class="ak-input"
            type="search"
            placeholder="搜索目标网址、短链或别名…"
            aria-label="关键词搜索"
            @input="onSearchInput"
            @keydown.enter.prevent="applySearch"
          />
        </label>
        <div class="ak-segmented" role="group" aria-label="状态筛选">
          <button
            v-for="option in STATUS_OPTIONS"
            :key="option.value"
            type="button"
            :class="{ 'is-active': filters.status === option.value }"
            :aria-pressed="filters.status === option.value"
            @click="setStatus(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </section>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadLinks">重试</button>
    </div>

    <section class="ak-table-card">
      <div class="ak-table-scroll">
        <table class="ak-table">
          <thead>
            <tr>
              <th :aria-sort="ariaSort('id')">
                <button type="button" class="ak-sort-btn" @click="toggleSort('id')">
                  ID
                  <span class="ak-sort-arrow" aria-hidden="true"></span>
                </button>
              </th>
              <th>目标网址</th>
              <th>短链</th>
              <th class="is-right" :aria-sort="ariaSort('hits')">
                <button type="button" class="ak-sort-btn" @click="toggleSort('hits')">
                  点击次数
                  <span class="ak-sort-arrow" aria-hidden="true"></span>
                </button>
              </th>
              <th>状态 / 限制</th>
              <th>归属</th>
              <th :aria-sort="ariaSort('date')">
                <button type="button" class="ak-sort-btn" @click="toggleSort('date')">
                  创建日期
                  <span class="ak-sort-arrow" aria-hidden="true"></span>
                </button>
              </th>
              <th :aria-sort="ariaSort('last_visit')">
                <button type="button" class="ak-sort-btn" @click="toggleSort('last_visit')">
                  上次访问
                  <span class="ak-sort-arrow" aria-hidden="true"></span>
                </button>
              </th>
              <th class="is-right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.id">
              <td class="is-numeric">{{ item.id }}</td>
              <td>
                <div class="ak-cell-stack">
                  <a :href="item.url" target="_blank" rel="noopener noreferrer" :title="item.url">
                    {{ truncateUrl(item.url) }}
                  </a>
                </div>
              </td>
              <td>
                <div class="ak-row" style="flex-wrap: nowrap; gap: 4px">
                  <a :href="item.shortUrl" target="_blank" rel="noopener noreferrer" class="ak-mono">{{ item.alias }}</a>
                  <button
                    type="button"
                    class="ak-icon-btn is-sm"
                    :aria-label="`复制短链 ${item.alias}`"
                    :title="copiedId === item.id ? '已复制' : '复制短链'"
                    @click="copyShortUrl(item)"
                  >
                    <i class="ak-ico" :class="copiedId === item.id ? 'ak-ico-check' : 'ak-ico-copy'" aria-hidden="true"></i>
                  </button>
                  <RouterLink
                    class="ak-icon-btn is-sm"
                    :to="`/stats/${encodeURIComponent(item.alias)}`"
                    :aria-label="`查看 ${item.alias} 的统计`"
                    title="查看统计"
                  >
                    <i class="ak-ico ak-ico-bar-chart" aria-hidden="true"></i>
                  </RouterLink>
                </div>
              </td>
              <td class="is-right is-numeric">{{ formatNumber(item.hits) }}</td>
              <td>
                <div class="ak-cell-stack">
                  <span class="ak-badge" :class="`is-${statusInfo(item).tone}`">{{ statusInfo(item).label }}</span>
                  <span class="ak-cell-sub">{{ limitText(item) }}</span>
                </div>
              </td>
              <td>
                <div class="ak-cell-stack">
                  <span>{{ ownerText(item) }}</span>
                  <span v-if="item.custom" class="ak-cell-sub">自定义别名</span>
                </div>
              </td>
              <td>
                <div class="ak-cell-stack">
                  <span class="ak-nowrap">{{ formatDate(item.date) }}</span>
                </div>
              </td>
              <td>
                <div class="ak-cell-stack">
                  <span class="ak-nowrap">{{ formatDateTime(item.lastVisit) }}</span>
                  <span class="ak-cell-sub">{{ item.lastVisitAgo || '—' }}</span>
                </div>
              </td>
              <td>
                <div class="ak-row-actions">
                  <button
                    type="button"
                    class="ak-btn is-secondary is-sm"
                    :disabled="togglingId === item.id"
                    @click="togglePause(item)"
                  >
                    <i class="ak-ico" :class="item.status === 'paused' ? 'ak-ico-play' : 'ak-ico-pause'" aria-hidden="true"></i>
                    {{ item.status === 'paused' ? '恢复' : '暂停' }}
                  </button>
                  <button type="button" class="ak-btn is-danger is-sm" :disabled="deleting && deleteTarget?.id === item.id" @click="askDelete(item)">
                    <i class="ak-ico ak-ico-trash" aria-hidden="true"></i>
                    删除
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!items.length" class="ak-empty-row">
              <td colspan="9">
                <div class="ak-empty">{{ loading ? '加载中…' : '暂无短链' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="ak-pager">
        <span class="ak-pager-total">共 {{ formatNumber(total) }} 条 · 第 {{ page }} / {{ totalPages }} 页</span>
        <label class="ak-pager-size">
          <span>每页</span>
          <select v-model.number="filters.pageSize" class="ak-select is-sm" aria-label="每页条数" @change="changePageSize">
            <option v-for="size in PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
          </select>
          <span>条</span>
        </label>
        <div class="ak-pager-nav">
          <button type="button" class="ak-icon-btn is-sm" aria-label="上一页" :disabled="page <= 1" @click="goToPage(page - 1)">
            <i class="ak-ico ak-ico-chevron-left" aria-hidden="true"></i>
          </button>
          <button
            v-for="num in pageNumbers"
            :key="num"
            type="button"
            class="ak-page-num"
            :class="{ 'is-current': num === page }"
            :aria-current="num === page ? 'page' : undefined"
            @click="goToPage(num)"
          >
            {{ num }}
          </button>
          <button type="button" class="ak-icon-btn is-sm" aria-label="下一页" :disabled="page >= totalPages" @click="goToPage(page + 1)">
            <i class="ak-ico ak-ico-chevron-right" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </section>

    <ConfirmModal
      :open="deleteTarget !== null"
      title="删除短链"
      :message="`确定删除短链 ${deleteTarget?.alias || ''} 吗？此操作无法撤销。`"
      confirm-text="确认删除"
      danger
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
