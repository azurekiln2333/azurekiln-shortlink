<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '@/api/client';
import { useToast } from '@/composables/useAppState';
import type { AuditLogItem, PaginatedResponse } from '@/types/api';

const { error: toastError } = useToast();

const PAGE_SIZE = 50;

const logs = ref<PaginatedResponse<AuditLogItem> | null>(null);
const loading = ref(false);
const loadError = ref('');
const actionFilter = ref('');
const page = ref(1);
const expandedId = ref<number | null>(null);

const items = computed(() => logs.value?.items ?? []);
const total = computed(() => logs.value?.total ?? 0);
const totalPages = computed(() => Math.max(logs.value?.totalPages ?? 1, 1));
const currentPage = computed(() => logs.value?.page ?? page.value);

const pageNumbers = computed(() => {
  const last = totalPages.value;
  const current = currentPage.value;
  const span = 5;
  let start = Math.max(1, current - Math.floor(span / 2));
  const end = Math.min(last, start + span - 1);
  start = Math.max(1, end - span + 1);
  const list: number[] = [];
  for (let i = start; i <= end; i += 1) list.push(i);
  return list;
});

function formatNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

function actionTone(action: string): 'success' | 'warning' | 'danger' | 'primary' | 'neutral' {
  if (/deleted|cleaned|reject|suspend|disable/.test(action)) return 'danger';
  if (/created|approved|resumed|enable/.test(action)) return 'success';
  if (/updated|paused/.test(action)) return 'primary';
  return 'neutral';
}

function badgeClass(action: string): string {
  const tone = actionTone(action);
  return tone === 'neutral' ? 'ak-badge' : `ak-badge is-${tone}`;
}

function targetText(log: AuditLogItem): string {
  if (!log.targetType) return '—';
  return log.targetId ? `${log.targetType} #${log.targetId}` : log.targetType;
}

function actorText(log: AuditLogItem): string {
  return log.actorUserId ? `${log.actorType} #${log.actorUserId}` : log.actorType;
}

function metadataJson(log: AuditLogItem): string {
  try {
    return JSON.stringify(log.metadata ?? {}, null, 2);
  } catch {
    return '{}';
  }
}

function formatDateTime(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ').slice(0, 19);
}

async function loadLogs(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    logs.value = await api.getAdminAuditLogs({
      page: page.value,
      pageSize: PAGE_SIZE,
      action: actionFilter.value.trim() || undefined,
    });
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载审计日志失败';
    toastError(loadError.value);
  } finally {
    loading.value = false;
  }
}

function applyFilter(): void {
  page.value = 1;
  expandedId.value = null;
  void loadLogs();
}

function resetFilter(): void {
  actionFilter.value = '';
  applyFilter();
}

function goToPage(next: number): void {
  const target = Math.min(Math.max(next, 1), totalPages.value);
  if (target === page.value) return;
  page.value = target;
  expandedId.value = null;
  void loadLogs();
}

function toggleRow(id: number): void {
  expandedId.value = expandedId.value === id ? null : id;
}

onMounted(() => {
  void loadLogs();
});
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">审计日志</h1>
          <p class="ak-hint">共 {{ formatNumber(total) }} 条记录，每页 {{ PAGE_SIZE }} 条</p>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="loadLogs">
          <i class="ak-ico ak-ico-refresh is-sm" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <section class="ak-filter-card" aria-label="审计日志筛选">
      <div class="ak-filter-row">
        <label class="ak-search">
          <span class="ak-search-icon" aria-hidden="true"><i class="ak-ico ak-ico-search"></i></span>
          <input
            v-model="actionFilter"
            class="ak-input"
            type="search"
            placeholder="按动作筛选，例如 link.deleted…"
            aria-label="动作筛选"
            @keydown.enter.prevent="applyFilter"
          />
        </label>
        <button type="button" class="ak-btn is-secondary" @click="applyFilter">
          <i class="ak-ico ak-ico-filter" aria-hidden="true"></i>
          筛选
        </button>
        <button type="button" class="ak-btn is-ghost" @click="resetFilter">清除</button>
      </div>
    </section>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadLogs">重试</button>
    </div>

    <section class="ak-table-card">
      <div class="ak-table-scroll">
        <table class="ak-table" style="min-width: 920px">
          <thead>
            <tr>
              <th>时间</th>
              <th>操作者</th>
              <th>动作</th>
              <th>目标</th>
              <th>详细信息</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="log in items" :key="log.id">
              <tr class="is-clickable" @click="toggleRow(log.id)">
                <td class="ak-nowrap">{{ formatDateTime(log.createdAt) }}</td>
                <td class="ak-nowrap">{{ actorText(log) }}</td>
                <td>
                  <code :class="badgeClass(log.action)" style="font-family: var(--ak-font-mono)">{{ log.action }}</code>
                </td>
                <td class="ak-nowrap">{{ targetText(log) }}</td>
                <td>
                  <span class="ak-mono ak-truncate" style="display: inline-block; max-width: 380px">
                    {{ JSON.stringify(log.metadata ?? {}) }}
                  </span>
                </td>
              </tr>
              <tr v-if="expandedId === log.id">
                <td colspan="5">
                  <div class="ak-kv-box">
                    <span class="ak-label">详细信息 JSON</span>
                    <pre class="ak-mono" style="margin: 0; white-space: pre-wrap; word-break: break-all">{{ metadataJson(log) }}</pre>
                  </div>
                </td>
              </tr>
            </template>
            <tr v-if="!items.length" class="ak-empty-row">
              <td colspan="5">
                <div class="ak-empty">{{ loading ? '加载中…' : '暂无审计记录' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="ak-pager">
        <span class="ak-pager-total">共 {{ formatNumber(total) }} 条 · 第 {{ currentPage }} / {{ totalPages }} 页</span>
        <div class="ak-pager-nav">
          <button
            type="button"
            class="ak-icon-btn is-sm"
            aria-label="上一页"
            :disabled="currentPage <= 1"
            @click="goToPage(currentPage - 1)"
          >
            <i class="ak-ico ak-ico-chevron-left" aria-hidden="true"></i>
          </button>
          <button
            v-for="num in pageNumbers"
            :key="num"
            type="button"
            class="ak-page-num"
            :class="{ 'is-current': num === currentPage }"
            :aria-current="num === currentPage ? 'page' : undefined"
            @click="goToPage(num)"
          >
            {{ num }}
          </button>
          <button
            type="button"
            class="ak-icon-btn is-sm"
            aria-label="下一页"
            :disabled="currentPage >= totalPages"
            @click="goToPage(currentPage + 1)"
          >
            <i class="ak-ico ak-ico-chevron-right" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
