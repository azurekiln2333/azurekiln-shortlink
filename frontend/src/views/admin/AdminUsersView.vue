<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import StatusBadge from '@/components/common/StatusBadge.vue';
import { api } from '@/api/client';
import { setPendingUsersCount, useToast } from '@/composables/useAppState';
import type { AdminUserItem, UserStatus } from '@/types/api';

type StatusFilter = 'all' | UserStatus;

const { success, error: toastError } = useToast();

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待审核' },
  { value: 'approved', label: '已批准' },
  { value: 'suspended', label: '已暂停' },
  { value: 'rejected', label: '已拒绝' },
];

const STATUS_META: Record<UserStatus, { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  pending: { label: '待审核', tone: 'warning' },
  approved: { label: '已批准', tone: 'success' },
  suspended: { label: '已暂停', tone: 'danger' },
  rejected: { label: '已拒绝', tone: 'neutral' },
};

const statusFilter = ref<StatusFilter>('all');
const users = ref<AdminUserItem[]>([]);
const loading = ref(false);
const loadError = ref('');
const actingId = ref<number | null>(null);

const pendingCount = computed(() => users.value.filter((user) => user.status === 'pending').length);

const visibleUsers = computed(() =>
  statusFilter.value === 'all' ? users.value : users.value.filter((user) => user.status === statusFilter.value)
);

const counts = computed(() => {
  const base: Record<StatusFilter, number> = { all: users.value.length, pending: 0, approved: 0, suspended: 0, rejected: 0 };
  for (const user of users.value) {
    base[user.status] += 1;
  }
  return base;
});

function statusMeta(status: UserStatus): { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' } {
  return STATUS_META[status] ?? { label: status, tone: 'neutral' };
}

function formatDateTime(value: string | null): string {
  if (!value) return '未登录';
  return value.replace('T', ' ').slice(0, 19);
}

async function loadUsers(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.getAdminUsers('all');
    users.value = result.items;
    setPendingUsersCount(result.items.filter((user) => user.status === 'pending').length);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载用户列表失败';
  } finally {
    loading.value = false;
  }
}

async function applyAction(user: AdminUserItem, action: 'approve' | 'suspend' | 'reject'): Promise<void> {
  if (actingId.value !== null) return;
  actingId.value = user.id;
  try {
    const result = await api.updateAdminUserStatus(user.id, action);
    success(result.message || '审核操作已完成');
    await loadUsers();
  } catch (err) {
    toastError(err instanceof Error ? err.message : '审核操作失败');
  } finally {
    actingId.value = null;
  }
}

onMounted(() => {
  void loadUsers();
});

function setFilter(value: StatusFilter): void {
  statusFilter.value = value;
}
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">用户审核</h1>
          <p class="ak-hint">
            共 {{ counts.all }} 位用户，待审核 {{ counts.pending }} 位<span v-if="statusFilter !== 'all'"> · 当前筛选后 {{ visibleUsers.length }} 位</span>
          </p>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="loadUsers">
          <i class="ak-ico ak-ico-refresh is-sm" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <section class="ak-filter-card" aria-label="用户状态筛选">
      <div class="ak-stats">
        <button
          v-for="item in FILTERS"
          :key="item.value"
          type="button"
          class="ak-stat-chip"
          :class="{ 'is-active': statusFilter === item.value }"
          :aria-pressed="statusFilter === item.value"
          @click="setFilter(item.value)"
        >
          <span class="ak-stat-label">{{ item.label }}</span>
          <span class="ak-stat-value">{{ counts[item.value] }}</span>
        </button>
      </div>
    </section>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadUsers">重试</button>
    </div>

    <div v-if="pendingCount > 0 && statusFilter === 'all'" class="ak-note is-warning">
      <div class="ak-note-title">有 {{ pendingCount }} 位用户等待审核</div>
      <div class="ak-note-sub">批准后用户才能创建短链，拒绝或暂停会立即生效。</div>
    </div>

    <section class="ak-table-card">
      <div class="ak-table-scroll">
        <table class="ak-table" style="min-width: 900px">
          <thead>
            <tr>
              <th>用户</th>
              <th>OAuth2 subject</th>
              <th>状态</th>
              <th>注册时间</th>
              <th>最近登录</th>
              <th class="is-right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="user in visibleUsers" :key="user.id">
              <td>
                <div class="ak-cell-stack">
                  <span class="ak-cell-strong">{{ user.displayName || '未命名用户' }}</span>
                  <span class="ak-cell-sub">{{ user.email || '—' }}</span>
                </div>
              </td>
              <td><code class="ak-mono">{{ user.subject }}</code></td>
              <td><StatusBadge :label="statusMeta(user.status).label" :tone="statusMeta(user.status).tone" dot /></td>
              <td class="ak-nowrap">{{ formatDateTime(user.createdAt) }}</td>
              <td class="ak-nowrap">{{ formatDateTime(user.lastLoginAt) }}</td>
              <td>
                <div class="ak-row-actions">
                  <button
                    v-if="user.status !== 'approved'"
                    type="button"
                    class="ak-btn is-secondary is-sm"
                    :disabled="actingId === user.id"
                    @click="applyAction(user, 'approve')"
                  >
                    批准
                  </button>
                  <button
                    v-if="user.status === 'approved'"
                    type="button"
                    class="ak-btn is-danger is-sm"
                    :disabled="actingId === user.id"
                    @click="applyAction(user, 'suspend')"
                  >
                    暂停
                  </button>
                  <button
                    v-if="user.status !== 'rejected'"
                    type="button"
                    class="ak-btn is-secondary is-sm"
                    :disabled="actingId === user.id"
                    @click="applyAction(user, 'reject')"
                  >
                    拒绝
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!visibleUsers.length" class="ak-empty-row">
              <td colspan="6">
                <div class="ak-empty">{{ loading ? '加载中…' : '暂无 OAuth2 用户' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
