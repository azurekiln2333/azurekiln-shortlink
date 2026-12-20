<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '@/api/client';
import ConfirmModal from '@/components/common/ConfirmModal.vue';
import CopyField from '@/components/common/CopyField.vue';
import StatusBadge from '@/components/common/StatusBadge.vue';
import { toDatetimeLocal } from '@/composables/useDatetime';
import { lockModalScroll, useEscapeKey } from '@/composables/useModal';
import { useAppState, useToast } from '@/composables/useAppState';
import type { ApiKeyItem, UserLinkItem } from '@/types/api';

const route = useRoute();
const router = useRouter();
const toast = useToast();
const { state } = useAppState();

const user = computed(() => state.data.auth.user);
const isApproved = computed(() => state.data.auth.canCreate);

const search = ref(typeof route.query.q === 'string' ? route.query.q : '');
const page = ref(typeof route.query.page === 'string' ? Math.max(1, Number(route.query.page) || 1) : 1);
const pageSize = 20;

const loading = ref(false);
const loadError = ref('');
const links = ref<UserLinkItem[]>([]);
const total = ref(0);
const totalPages = ref(1);

const statusLabels: Record<string, string> = {
  active: '正常',
  paused: '已暂停',
  expired: '已过期',
  limit_reached: '已达点击上限',
};

const statusTones: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  active: 'success',
  paused: 'warning',
  expired: 'danger',
  limit_reached: 'danger',
};

// ---------------------------------------------------------------- editing ---

interface EditDraft {
  longurl: string;
  expires_at: string;
  max_hits: string;
}

const editingId = ref<number | null>(null);
const editDraft = reactive<EditDraft>({ longurl: '', expires_at: '', max_hits: '' });
const savingEdit = ref(false);

function startEdit(link: UserLinkItem): void {
  editingId.value = link.id;
  editDraft.longurl = link.url;
  editDraft.expires_at = toDatetimeLocal(link.expiresAt);
  editDraft.max_hits = link.maxHits === null ? '' : String(link.maxHits);
}

function cancelEdit(): void {
  editingId.value = null;
}

async function saveEdit(link: UserLinkItem): Promise<void> {
  savingEdit.value = true;
  try {
    const payload: Parameters<typeof api.updateMyLink>[1] = {
      longurl: editDraft.longurl.trim(),
    };
    payload.expires_at = editDraft.expires_at || '';
    const rawHits = editDraft.max_hits.trim();
    payload.max_hits = rawHits === '' ? null : Number(rawHits);
    await api.updateMyLink(link.id, payload);
    toast.success('短链设置已更新');
    editingId.value = null;
    await loadLinks();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '更新失败');
  } finally {
    savingEdit.value = false;
  }
}

// --------------------------------------------------------------- toggling ---

const busyId = ref<number | null>(null);

async function toggle(link: UserLinkItem): Promise<void> {
  busyId.value = link.id;
  try {
    const res = await api.toggleMyLink(link.id);
    toast.success(res.message || (res.status === 'active' ? '短链已恢复' : '短链已暂停'));
    await loadLinks();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '操作失败');
  } finally {
    busyId.value = null;
  }
}

// --------------------------------------------------------------- deleting ---

const confirmOpen = ref(false);
const confirmTarget = ref<UserLinkItem | null>(null);
const deleting = ref(false);

function askDelete(link: UserLinkItem): void {
  confirmTarget.value = link;
  confirmOpen.value = true;
}

async function confirmDelete(): Promise<void> {
  const target = confirmTarget.value;
  if (!target) return;
  deleting.value = true;
  try {
    const res = await api.deleteMyLink(target.id);
    toast.success(res.message || '短链已删除');
    confirmOpen.value = false;
    confirmTarget.value = null;
    await loadLinks();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '删除失败');
  } finally {
    deleting.value = false;
  }
}

// ------------------------------------------------------------ qr preview ---

const qrOpen = ref(false);
const qrTarget = ref<UserLinkItem | null>(null);
let releaseQrLock: (() => void) | null = null;

function openQr(link: UserLinkItem): void {
  qrTarget.value = link;
  qrOpen.value = true;
}

function closeQr(): void {
  qrOpen.value = false;
  qrTarget.value = null;
}

watch(qrOpen, (open) => {
  if (open && !releaseQrLock) {
    releaseQrLock = lockModalScroll();
  } else if (!open && releaseQrLock) {
    releaseQrLock();
    releaseQrLock = null;
  }
});

useEscapeKey(closeQr, () => qrOpen.value);

async function copyText(value: string, message = '已复制到剪贴板'): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(message);
  } catch {
    toast.error('复制失败，请手动选择并复制');
  }
}

function copyShortLink(link: UserLinkItem): void {
  void copyText(link.shortUrl, '短链已复制');
}

const qrSrc = computed(() =>
  qrTarget.value
    ? `/api/qr?text=${encodeURIComponent(qrTarget.value.shortUrl)}&size=260`
    : ''
);

// ---------------------------------------------------------------- loading ---

async function loadLinks(): Promise<void> {
  if (!isApproved.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const res = await api.getMyLinks({
      q: search.value.trim() || undefined,
      page: page.value,
      pageSize,
    });
    links.value = res.items;
    total.value = res.total;
    totalPages.value = Math.max(1, res.totalPages);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载我的短链失败';
  } finally {
    loading.value = false;
  }
}

function applySearch(): void {
  page.value = 1;
  void router.replace({
    query: { ...route.query, q: search.value.trim() || undefined, page: undefined },
  });
  void loadLinks();
}

function clearSearch(): void {
  search.value = '';
  page.value = 1;
  void router.replace({ query: {} });
  void loadLinks();
}

function goPage(next: number): void {
  if (next < 1 || next > totalPages.value) return;
  page.value = next;
  void router.replace({ query: { ...route.query, page: next === 1 ? undefined : String(next) } });
  void loadLinks();
}

// Keep local state aligned with the URL when the browser navigates back/forward.
watch(
  () => [route.query.q, route.query.page],
  ([nextQ, nextPage]) => {
    const q = typeof nextQ === 'string' ? nextQ : '';
    const p = typeof nextPage === 'string' ? Math.max(1, Number(nextPage) || 1) : 1;
    if (q === search.value && p === page.value) return;
    search.value = q;
    page.value = p;
    void loadLinks();
  }
);

// ---------------------------------------------------------------- api keys ---

const apiKeys = ref<ApiKeyItem[]>([]);
const apiKeysLoading = ref(false);
const keyLabel = ref('');
const creatingKey = ref(false);
const newKeyToken = ref('');
const revokeTarget = ref<ApiKeyItem | null>(null);

async function loadKeys(): Promise<void> {
  if (!isApproved.value) return;
  apiKeysLoading.value = true;
  try {
    const res = await api.getMyApiKeys();
    apiKeys.value = res.items;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '加载 API Key 失败');
  } finally {
    apiKeysLoading.value = false;
  }
}

async function createKey(): Promise<void> {
  creatingKey.value = true;
  try {
    const created = await api.createMyApiKey(keyLabel.value.trim());
    newKeyToken.value = created.token;
    keyLabel.value = '';
    toast.success('API Key 已创建');
    await loadKeys();
  } catch (err) {
    const message =
      err instanceof ApiError && err.status === 429
        ? 'API Key 创建过于频繁，请稍后再试。'
        : err instanceof Error
          ? err.message
          : '创建 API Key 失败';
    toast.error(message);
  } finally {
    creatingKey.value = false;
  }
}

async function revokeKey(): Promise<void> {
  const target = revokeTarget.value;
  if (!target) return;
  try {
    await api.revokeMyApiKey(target.id);
    toast.success('API Key 已撤销');
    revokeTarget.value = null;
    await loadKeys();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '撤销失败');
  }
}

onMounted(async () => {
  if (isApproved.value) {
    await Promise.all([loadLinks(), loadKeys()]);
  }
});
</script>

<template>
  <div class="ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Link workspace</p>
          <h1 class="ak-page-title">我的短链</h1>
        </div>
      </div>
      <div class="ak-page-actions">
        <RouterLink class="ak-btn is-secondary is-sm" :to="{ name: 'home' }">
          <i class="ak-ico is-sm ak-ico-plus" aria-hidden="true"></i>
          创建短链
        </RouterLink>
      </div>
    </header>

    <section v-if="!user" class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto"><i class="ak-ico is-xl ak-ico-lock" aria-hidden="true"></i></div>
        <h2 class="ak-card-title">请先登录</h2>
        <p class="ak-muted">请先使用 OAuth2 登录并等待管理员审核，通过后才能管理短链。</p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'account' }">
            <i class="ak-ico is-sm ak-ico-login" aria-hidden="true"></i>
            前往用户账户
          </RouterLink>
        </div>
      </div>
    </section>

    <section v-else-if="!isApproved" class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto"><i class="ak-ico is-xl ak-ico-clock" aria-hidden="true"></i></div>
        <h2 class="ak-card-title">账号通过审核后才能管理短链</h2>
        <p class="ak-muted">当前账号状态尚未通过管理员审核，请耐心等待或联系管理员。</p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'account' }">
            <i class="ak-ico is-sm ak-ico-user" aria-hidden="true"></i>
            查看账户状态
          </RouterLink>
          <RouterLink class="ak-btn is-ghost" :to="{ name: 'contact' }">
            <i class="ak-ico is-sm ak-ico-mail" aria-hidden="true"></i>
            联系我们
          </RouterLink>
        </div>
      </div>
    </section>

    <template v-else>
      <form class="ak-filter-card" @submit.prevent="applySearch">
        <div class="ak-filter-row">
          <label class="ak-search">
            <span class="ak-search-icon"><i class="ak-ico ak-ico-search" aria-hidden="true"></i></span>
            <input
              v-model="search"
              class="ak-input"
              type="search"
              placeholder="搜索短链或目标网址"
              aria-label="搜索短链或目标网址"
            />
          </label>
          <button type="submit" class="ak-btn is-secondary">搜索</button>
          <button v-if="search" type="button" class="ak-btn is-ghost" @click="clearSearch">清除</button>
          <span class="ak-grow"></span>
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-plus" aria-hidden="true"></i>
            创建短链
          </RouterLink>
        </div>
      </form>

      <div v-if="loadError" class="ak-alert is-danger" role="alert">
        <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
        <span>{{ loadError }}</span>
        <button type="button" class="ak-link" @click="loadLinks">重试</button>
      </div>

      <section class="ak-table-card">
        <div class="ak-table-scroll">
          <table class="ak-table" style="min-width: 1020px">
            <thead>
              <tr>
                <th>短链</th>
                <th>目标网址</th>
                <th>状态 / 限制</th>
                <th class="is-right">点击</th>
                <th>编辑</th>
                <th class="is-right">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="loading && !links.length">
                <td colspan="6"><div class="ak-skeleton-line"></div></td>
              </tr>
              <tr v-for="link in links" :key="link.id">
                <td>
                  <div class="ak-cell-stack">
                    <a class="ak-mono" :href="link.shortUrl" target="_blank" rel="noopener noreferrer">
                      {{ link.alias }}
                    </a>
                    <RouterLink class="ak-link" :to="{ name: 'stats', params: { alias: link.alias } }">
                      查看统计
                    </RouterLink>
                  </div>
                </td>
                <td>
                  <span class="ak-url-cell" :title="link.url">{{ link.url }}</span>
                </td>
                <td>
                  <div class="ak-cell-stack">
                    <StatusBadge
                      :tone="statusTones[link.effectiveStatus] || 'neutral'"
                      :label="statusLabels[link.effectiveStatus] || link.effectiveStatus"
                      dot
                    />
                    <span class="ak-cell-sub">
                      {{ link.maxHits === null ? '不限点击' : `上限 ${link.maxHits}` }}
                      <template v-if="link.expiresAt"> · {{ link.expiresAt }}</template>
                      <template v-if="link.hasPassword"> · 密码保护</template>
                    </span>
                  </div>
                </td>
                <td class="is-right is-numeric">{{ link.hits }}</td>
                <td>
                  <div v-if="editingId === link.id" class="ak-stack-sm" style="min-width: 220px">
                    <input v-model="editDraft.longurl" class="ak-input is-mono" type="url" aria-label="目标网址" />
                    <input v-model="editDraft.expires_at" class="ak-input" type="datetime-local" aria-label="过期时间" />
                    <input
                      v-model="editDraft.max_hits"
                      class="ak-input"
                      type="number"
                      min="1"
                      :placeholder="`不限点击（已点击 ${link.hits}）`"
                      aria-label="最大点击数"
                    />
                    <div class="ak-form-actions">
                      <button
                        type="button"
                        class="ak-btn is-primary is-sm"
                        :disabled="savingEdit"
                        @click="saveEdit(link)"
                      >
                        <i class="ak-ico is-sm ak-ico-save" aria-hidden="true"></i>
                        保存
                      </button>
                      <button type="button" class="ak-btn is-ghost is-sm" @click="cancelEdit">取消</button>
                    </div>
                  </div>
                  <button v-else type="button" class="ak-btn is-secondary is-sm" @click="startEdit(link)">
                    <i class="ak-ico is-sm ak-ico-edit" aria-hidden="true"></i>
                    编辑
                  </button>
                </td>
                <td class="is-right">
                  <div class="ak-row-actions">
                    <button type="button" class="ak-icon-btn is-sm" title="复制短链" @click="copyShortLink(link)">
                      <i class="ak-ico is-sm ak-ico-copy" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="ak-icon-btn is-sm" title="二维码" @click="openQr(link)">
                      <i class="ak-ico is-sm ak-ico-qrcode" aria-hidden="true"></i>
                    </button>
                    <button
                      type="button"
                      class="ak-btn is-secondary is-sm"
                      :disabled="busyId === link.id"
                      @click="toggle(link)"
                    >
                      <i
                        class="ak-ico is-sm"
                        :class="link.status === 'paused' ? 'ak-ico-play' : 'ak-ico-pause'"
                        aria-hidden="true"
                      ></i>
                      {{ link.status === 'paused' ? '恢复' : '暂停' }}
                    </button>
                    <button type="button" class="ak-btn is-danger is-sm" @click="askDelete(link)">
                      <i class="ak-ico is-sm ak-ico-trash" aria-hidden="true"></i>
                      删除
                    </button>
                  </div>
                </td>
              </tr>
              <tr v-if="!loading && !links.length" class="ak-empty-row">
                <td colspan="6">
                  <div class="ak-empty" style="border: 0; background: transparent">
                    <div class="ak-empty-icon"><i class="ak-ico is-xl ak-ico-link" aria-hidden="true"></i></div>
                    <p class="ak-empty-title">{{ search ? '没有匹配的短链' : '你还没有创建短链' }}</p>
                    <RouterLink class="ak-btn is-primary is-sm" :to="{ name: 'home' }">立即创建</RouterLink>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="ak-pager">
          <span class="ak-pager-total">共 {{ total }} 条 · 第 {{ page }} / {{ totalPages }} 页</span>
          <div class="ak-pager-nav">
            <button type="button" class="ak-icon-btn is-sm" aria-label="上一页" :disabled="page <= 1" @click="goPage(page - 1)">
              <i class="ak-ico is-sm ak-ico-chevron-left" aria-hidden="true"></i>
            </button>
            <span class="ak-page-num is-current">{{ page }}</span>
            <button
              type="button"
              class="ak-icon-btn is-sm"
              aria-label="下一页"
              :disabled="page >= totalPages"
              @click="goPage(page + 1)"
            >
              <i class="ak-ico is-sm ak-ico-chevron-right" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </section>

      <section class="ak-card">
        <div class="ak-card-head">
          <div>
            <p class="ak-eyebrow">Developer access</p>
            <h2 class="ak-card-title">API Key</h2>
          </div>
          <span class="ak-hint">用于外部程序调用创建接口</span>
        </div>
        <div class="ak-card-body ak-stack">
          <form class="ak-input-group" @submit.prevent="createKey">
            <input
              v-model="keyLabel"
              class="ak-input"
              type="text"
              maxlength="100"
              placeholder="名称，例如：个人脚本"
              aria-label="API Key 名称"
            />
            <button type="submit" class="ak-btn is-primary" :disabled="creatingKey">
              <i class="ak-ico is-sm" :class="creatingKey ? 'ak-ico-loader ak-spin' : 'ak-ico-key'" aria-hidden="true"></i>
              创建 Key
            </button>
          </form>

          <div v-if="newKeyToken" class="ak-secret-box">
            <p class="ak-note-title">新的 API Key</p>
            <p class="ak-hint">这串密钥不会再次显示，请现在复制并妥善保存。</p>
            <code>{{ newKeyToken }}</code>
            <div class="ak-form-actions">
              <button type="button" class="ak-btn is-secondary is-sm" @click="copyText(newKeyToken, 'API Key 已复制')">
                <i class="ak-ico is-sm ak-ico-copy" aria-hidden="true"></i>
                复制密钥
              </button>
              <button type="button" class="ak-btn is-ghost is-sm" @click="newKeyToken = ''">我已保存</button>
            </div>
          </div>

          <div class="ak-table-scroll">
            <table class="ak-table">
              <thead>
                <tr>
                  <th>名称</th>
                  <th>前缀</th>
                  <th>创建时间</th>
                  <th>最近使用</th>
                  <th>状态</th>
                  <th class="is-right"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="apiKeysLoading && !apiKeys.length">
                  <td colspan="6"><div class="ak-skeleton-line"></div></td>
                </tr>
                <tr v-for="key in apiKeys" :key="key.id">
                  <td>{{ key.label || '未命名' }}</td>
                  <td><code class="ak-mono">{{ key.keyPrefix }}…</code></td>
                  <td>{{ key.createdAt }}</td>
                  <td>{{ key.lastUsedAt || '尚未使用' }}</td>
                  <td>
                    <StatusBadge
                      :tone="key.revokedAt ? 'danger' : 'success'"
                      :label="key.revokedAt ? '已撤销' : '有效'"
                      dot
                    />
                  </td>
                  <td class="is-right">
                    <button
                      v-if="!key.revokedAt"
                      type="button"
                      class="ak-btn is-danger is-sm"
                      @click="revokeTarget = key"
                    >
                      撤销
                    </button>
                  </td>
                </tr>
                <tr v-if="!apiKeysLoading && !apiKeys.length" class="ak-empty-row">
                  <td colspan="6" class="ak-center-text ak-muted">暂无 API Key</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>

    <ConfirmModal
      :open="confirmOpen"
      title="删除短链"
      :message="`确定删除短链「${confirmTarget?.alias || ''}」吗？该操作不可撤销，相关点击记录也会一并删除。`"
      confirm-text="删除"
      danger
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="confirmOpen = false"
    />

    <ConfirmModal
      :open="revokeTarget !== null"
      title="撤销 API Key"
      :message="`撤销后「${revokeTarget?.label || '未命名'}」将立即失效，无法恢复。`"
      confirm-text="撤销"
      danger
      @confirm="revokeKey"
      @cancel="revokeTarget = null"
    />

    <Teleport to="body">
      <Transition name="ak-modal-pop">
        <div
          v-if="qrOpen && qrTarget"
          class="ak-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="my-link-qr-title"
          @click.self="closeQr"
        >
          <div class="ak-modal is-sm">
            <div class="ak-modal-head">
              <div class="ak-modal-titles">
                <h2 id="my-link-qr-title" class="ak-modal-title">短链二维码</h2>
                <p class="ak-modal-subtitle">{{ qrTarget.alias }}</p>
              </div>
              <button type="button" class="ak-icon-btn is-sm" aria-label="关闭" @click="closeQr">
                <i class="ak-ico is-sm ak-ico-x" aria-hidden="true"></i>
              </button>
            </div>
            <div class="ak-modal-body">
              <div class="ak-qr-card">
                <img :src="qrSrc" :alt="`${qrTarget.alias} 二维码`" width="260" height="260" />
              </div>
              <CopyField :value="qrTarget.shortUrl" label="短链地址" monospace />
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
