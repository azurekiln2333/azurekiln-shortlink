<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ConfirmModal from '@/components/common/ConfirmModal.vue';
import { api } from '@/api/client';
import { loadBootstrap, setPendingUsersCount, useAppState, useToast } from '@/composables/useAppState';
import type { AdminCleanResponse, AdminOverviewResponse } from '@/types/api';

const { state } = useAppState();
const { success, error: toastError } = useToast();

const overview = ref<AdminOverviewResponse | null>(null);
const loading = ref(true);
const loadError = ref('');

const cleanDays = ref<number | null>(30);
const cleanModalOpen = ref(false);
const cleaning = ref(false);
const cleanResult = ref<AdminCleanResponse | null>(null);

const adminUser = computed(() => overview.value?.adminUser || state.data.auth.admin?.username || '管理员');

const metricCards = computed(() => [
  { label: '总点击', value: overview.value?.stats.totalClicks ?? 0, tone: 'primary' as const },
  { label: '总计转址', value: overview.value?.stats.totalLinks ?? 0, tone: 'success' as const },
  { label: '今日转址', value: overview.value?.stats.todayLinks ?? 0, tone: 'sky' as const },
  { label: '待审核用户', value: overview.value?.stats.pendingUsers ?? 0, tone: 'warning' as const, to: '/admin/users' },
]);

const latestLinks = computed(() => overview.value?.latestLinks ?? []);

function formatNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

function truncateUrl(value: string, max = 50): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}...`;
}

function formatDate(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ').slice(0, 19);
}

function statusLabel(effective: string, status: string): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } {
  if (effective === 'expired') return { label: '已过期', tone: 'danger' };
  if (effective === 'limit_reached') return { label: '已达上限', tone: 'danger' };
  if (effective === 'paused' || status === 'paused') return { label: '已暂停', tone: 'warning' };
  return { label: '正常', tone: 'success' };
}

async function loadOverview(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const data = await api.getAdminOverview();
    overview.value = data;
    setPendingUsersCount(data.stats.pendingUsers || 0);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载运营概览失败';
  } finally {
    loading.value = false;
  }
}

watch(
  () => overview.value?.stats.pendingUsers,
  (value) => {
    if (typeof value === 'number') setPendingUsersCount(value);
  }
);

onMounted(() => {
  void loadOverview();
});

function openCleanModal(): void {
  const days = cleanDays.value;
  if (days === null || !Number.isFinite(Number(days)) || Number(days) < 0) {
    toastError('请输入有效的天数（不少于 0）');
    return;
  }
  cleanModalOpen.value = true;
}

async function confirmClean(): Promise<void> {
  if (cleaning.value) return;
  const days = Number(cleanDays.value);
  cleaning.value = true;
  try {
    const result = await api.cleanOldLinks(days);
    cleanResult.value = result;
    success(result.message || '清理完成');
    cleanModalOpen.value = false;
    await Promise.all([loadOverview(), loadBootstrap(true)]);
  } catch (err) {
    toastError(err instanceof Error ? err.message : '清理旧链接失败');
  } finally {
    cleaning.value = false;
  }
}
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">运营概览</h1>
          <p class="ak-hint">欢迎，{{ adminUser }}</p>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="loadOverview">
          <i class="ak-ico ak-ico-refresh is-sm" aria-hidden="true"></i>
          刷新
        </button>
        <RouterLink class="ak-btn is-primary is-sm" to="/admin/links">
          <i class="ak-ico ak-ico-link is-sm" aria-hidden="true"></i>
          链接管理
        </RouterLink>
      </div>
    </header>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadOverview">重试</button>
    </div>

    <section class="ak-summary" aria-label="短链统计">
      <div v-for="card in metricCards" :key="card.label" class="ak-summary-item">
        <span class="ak-summary-key">
          <span class="ak-stat-bar" :class="`tone-${card.tone}`" aria-hidden="true"></span>
          {{ card.label }}
        </span>
        <span class="ak-summary-val">
          <RouterLink v-if="card.to" class="ak-link" :to="card.to">{{ formatNumber(card.value) }}</RouterLink>
          <template v-else>{{ formatNumber(card.value) }}</template>
        </span>
      </div>
    </section>

    <section class="ak-card" aria-labelledby="latest-links-title">
      <div class="ak-card-head">
        <h2 id="latest-links-title" class="ak-card-title">最新 10 条链接</h2>
        <div class="ak-card-actions">
          <RouterLink class="ak-btn is-secondary is-sm" to="/admin/links">
            <i class="ak-ico ak-ico-list is-sm" aria-hidden="true"></i>
            查看全部
          </RouterLink>
        </div>
      </div>

      <div class="ak-table-scroll">
        <table class="ak-table">
          <thead>
            <tr>
              <th>目标网址</th>
              <th>短链</th>
              <th class="is-right">点击</th>
              <th>状态</th>
              <th>创建日期</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="link in latestLinks" :key="link.id">
              <td>
                <a :href="link.url" target="_blank" rel="noopener noreferrer" :title="link.url">
                  {{ truncateUrl(link.url) }}
                </a>
              </td>
              <td>
                <a :href="link.shortUrl" target="_blank" rel="noopener noreferrer" class="ak-mono">{{ link.alias }}</a>
              </td>
              <td class="is-right is-numeric">{{ formatNumber(link.hits) }}</td>
              <td>
                <span class="ak-badge" :class="`is-${statusLabel(link.effectiveStatus, link.status).tone}`">
                  {{ statusLabel(link.effectiveStatus, link.status).label }}
                </span>
              </td>
              <td class="ak-nowrap">{{ formatDate(link.date) }}</td>
            </tr>
            <tr v-if="!latestLinks.length" class="ak-empty-row">
              <td colspan="5">
                <div class="ak-empty">{{ loading ? '加载中…' : '暂无短链' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="ak-card">
      <div class="ak-card-head">
        <h2 class="ak-card-title">旧链接清理</h2>
        <span class="ak-hint">会同时清理超出保留期的点击分析与过期限流记录</span>
      </div>
      <div class="ak-card-section">
        <div class="ak-row">
          <span>删除上次访问时间早于</span>
          <input
            v-model.number="cleanDays"
            class="ak-input"
            style="width: 96px"
            type="number"
            min="0"
            aria-label="天数"
          />
          <span>天的链接</span>
          <button type="button" class="ak-btn is-danger" :disabled="cleaning" @click="openCleanModal">
            <i class="ak-ico ak-ico-trash" aria-hidden="true"></i>
            删除
          </button>
        </div>
      </div>

      <div v-if="cleanResult" class="ak-card-section" role="status">
        <div class="ak-note is-success">
          <div class="ak-note-title">{{ cleanResult.message || '清理成功' }}</div>
          <div class="ak-note-sub">
            已删除链接 {{ formatNumber(cleanResult.deletedLinks) }} 条 · 点击记录
            {{ formatNumber(cleanResult.deletedClicks) }} 条 · 限流记录 {{ formatNumber(cleanResult.deletedRateLimits) }} 条
            （分析保留期 {{ cleanResult.retentionDays }} 天）
          </div>
        </div>
      </div>
    </section>

    <ConfirmModal
      :open="cleanModalOpen"
      title="确认清理旧链接"
      :message="`确定删除上次访问时间早于 ${cleanDays} 天的链接吗？此操作无法撤销。`"
      confirm-text="确认删除"
      danger
      :loading="cleaning"
      @confirm="confirmClean"
      @cancel="cleanModalOpen = false"
    />
  </div>
</template>
