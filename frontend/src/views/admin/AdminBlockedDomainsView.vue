<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import ConfirmModal from '@/components/common/ConfirmModal.vue';
import StatusBadge from '@/components/common/StatusBadge.vue';
import { api } from '@/api/client';
import { useToast } from '@/composables/useAppState';
import type { BlockedDomainItem } from '@/types/api';

const { success, error: toastError } = useToast();

const domains = ref<BlockedDomainItem[]>([]);
const loading = ref(false);
const loadError = ref('');
const saving = ref(false);
const togglingId = ref<number | null>(null);
const deleteTarget = ref<BlockedDomainItem | null>(null);
const deleting = ref(false);

const form = reactive({ hostname: '', note: '' });

const enabledCount = computed(() => domains.value.filter((item) => item.enabled).length);

function formatDateTime(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ').slice(0, 19);
}

async function loadDomains(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.getBlockedDomains();
    domains.value = result.items;
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载黑名单失败';
  } finally {
    loading.value = false;
  }
}

function normalizeHostname(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/\.$/, '');
}

const hostnameValid = computed(() => /^(?=.{1,255}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(normalizeHostname(form.hostname)));

async function submit(): Promise<void> {
  if (saving.value) return;
  const hostname = normalizeHostname(form.hostname);
  if (!hostnameValid.value) {
    toastError('请输入有效的域名或主机名');
    return;
  }
  saving.value = true;
  try {
    const result = await api.addBlockedDomain({ hostname, note: form.note.trim() });
    success(result.message || '域名已加入黑名单');
    form.hostname = '';
    form.note = '';
    await loadDomains();
  } catch (err) {
    toastError(err instanceof Error ? err.message : '添加黑名单失败');
  } finally {
    saving.value = false;
  }
}

async function toggleEnabled(item: BlockedDomainItem): Promise<void> {
  if (togglingId.value !== null) return;
  togglingId.value = item.id;
  try {
    const result = await api.setBlockedDomainEnabled(item.id, !item.enabled);
    success(result.message || (item.enabled ? '域名规则已停用' : '域名规则已启用'));
    await loadDomains();
  } catch (err) {
    toastError(err instanceof Error ? err.message : '更新域名规则失败');
  } finally {
    togglingId.value = null;
  }
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value || deleting.value) return;
  const target = deleteTarget.value;
  deleting.value = true;
  try {
    const result = await api.deleteBlockedDomain(target.id);
    success(result.message || '域名规则已删除');
    deleteTarget.value = null;
    await loadDomains();
  } catch (err) {
    toastError(err instanceof Error ? err.message : '删除域名规则失败');
  } finally {
    deleting.value = false;
  }
}

onMounted(() => {
  void loadDomains();
});
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">域名黑名单</h1>
          <p class="ak-hint">共 {{ domains.length }} 条规则，其中 {{ enabledCount }} 条启用中</p>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="loadDomains">
          <i class="ak-ico ak-ico-refresh is-sm" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <section class="ak-card">
      <div class="ak-card-head">
        <h2 class="ak-card-title">添加黑名单</h2>
      </div>
      <div class="ak-card-section">
        <form class="ak-stack" @submit.prevent="submit">
          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="blocked-hostname">域名或主机名</label>
              <input
                id="blocked-hostname"
                v-model="form.hostname"
                class="ak-input"
                type="text"
                maxlength="255"
                placeholder="example.com 或 evil.example.com"
                required
              />
              <span class="ak-hint">支持粘贴完整网址，会自动提取主机名。</span>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="blocked-note">备注 <span class="ak-label-note">（可选）</span></label>
              <input
                id="blocked-note"
                v-model="form.note"
                class="ak-input"
                type="text"
                maxlength="255"
                placeholder="例如：恶意跳转、垃圾推广"
              />
            </div>
          </div>
          <div class="ak-row-between">
            <p class="ak-hint" style="margin: 0">
              <i class="ak-ico ak-ico-info is-sm" aria-hidden="true"></i>
              规则会同时匹配填写域名及其所有子域名，新建或编辑短链时生效。
            </p>
            <button type="submit" class="ak-btn is-primary" :disabled="saving">
              <i class="ak-ico ak-ico-ban" aria-hidden="true"></i>
              {{ saving ? '提交中…' : '加入黑名单' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadDomains">重试</button>
    </div>

    <section class="ak-table-card">
      <div class="ak-table-scroll">
        <table class="ak-table">
          <thead>
            <tr>
              <th>域名</th>
              <th>备注</th>
              <th>状态</th>
              <th>创建时间</th>
              <th>创建者</th>
              <th class="is-right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in domains" :key="item.id">
              <td><code class="ak-mono">{{ item.hostname }}</code></td>
              <td>{{ item.note || '—' }}</td>
              <td>
                <StatusBadge :label="item.enabled ? '启用' : '已停用'" :tone="item.enabled ? 'success' : 'neutral'" dot />
              </td>
              <td class="ak-nowrap">{{ formatDateTime(item.createdAt) }}</td>
              <td>{{ item.createdBy || '—' }}</td>
              <td>
                <div class="ak-row-actions">
                  <button
                    type="button"
                    class="ak-btn is-secondary is-sm"
                    :disabled="togglingId === item.id"
                    @click="toggleEnabled(item)"
                  >
                    {{ item.enabled ? '停用' : '启用' }}
                  </button>
                  <button type="button" class="ak-btn is-danger is-sm" @click="deleteTarget = item">
                    删除
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!domains.length" class="ak-empty-row">
              <td colspan="6">
                <div class="ak-empty">{{ loading ? '加载中…' : '暂无黑名单规则' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <ConfirmModal
      :open="deleteTarget !== null"
      title="删除黑名单规则"
      :message="`确定删除域名 ${deleteTarget?.hostname || ''} 的黑名单规则吗？删除后该域名将不再被拦截。`"
      confirm-text="确认删除"
      danger
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
