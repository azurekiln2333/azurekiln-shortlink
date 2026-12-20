<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { PublicLinkSummary, StaticsResponse } from '@/types/api';

type TabKey = 'latest' | 'popular' | 'recent';

const route = useRoute();
const router = useRouter();

const tabs: Array<{ key: TabKey; label: string; icon: string }> = [
  { key: 'latest', label: '最新地址', icon: 'clock' },
  { key: 'popular', label: '访问最多', icon: 'bar-chart' },
  { key: 'recent', label: '最近访问', icon: 'history' },
];

const loading = ref(true);
const loadError = ref('');
const data = ref<StaticsResponse>({ latest: [], popular: [], recent: [] });

const activeTab = computed<TabKey>(() => {
  const hash = typeof route.hash === 'string' ? route.hash.replace(/^#/, '') : '';
  const queryTab = typeof route.query.tab === 'string' ? route.query.tab : '';
  const candidate = queryTab || hash;
  if (candidate === 'popular' || candidate === 'recent' || candidate === 'latest') return candidate;
  return 'latest';
});

const activeRows = computed<PublicLinkSummary[]>(() => data.value[activeTab.value] || []);

const activeTitle = computed(() => tabs.find((tab) => tab.key === activeTab.value)?.label || '最新地址');

function selectTab(key: TabKey): void {
  const query = { ...route.query, tab: key };
  void router.replace({ query, hash: `#${key}` });
}

function truncateUrl(url: string): string {
  return url.length > 64 ? `${url.slice(0, 64)}...` : url;
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    data.value = await api.getStatics();
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载公开统计失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Link activity</p>
          <h1 class="ak-page-title">短链统计</h1>
        </div>
      </div>
      <div class="ak-page-actions">
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="load">
          <i class="ak-ico is-sm ak-ico-refresh" :class="{ 'ak-spin': loading }" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <p class="ak-muted">
      查看公开短链的创建、访问和点击情况。带密码的短链不会出现在公开列表中。
    </p>

    <nav class="ak-tabs" role="tablist" aria-label="统计视图">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        role="tab"
        class="ak-tab"
        :class="{ 'is-active': activeTab === tab.key }"
        :aria-selected="activeTab === tab.key"
        @click="selectTab(tab.key)"
      >
        <i class="ak-ico is-sm" :class="`ak-ico-${tab.icon}`" aria-hidden="true"></i>
        {{ tab.label }}
        <span class="ak-tab-count">{{ data[tab.key].length }}</span>
      </button>
    </nav>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
      <span>{{ loadError }}</span>
      <button type="button" class="ak-link" @click="load">重试</button>
    </div>

    <section class="ak-table-card" aria-live="polite">
      <div class="ak-card-head">
        <h2 class="ak-card-title">{{ activeTitle }}</h2>
        <span class="ak-hint">仅显示最近 10 条公开短链</span>
      </div>
      <div class="ak-table-scroll">
        <table class="ak-table" style="min-width: 760px">
          <thead>
            <tr>
              <th>目标网址</th>
              <th>短链</th>
              <th class="is-right">点击</th>
              <th>最后访问</th>
              <th class="is-right">操作</th>
            </tr>
          </thead>
          <tbody v-if="loading">
            <tr v-for="n in 3" :key="`skeleton-${n}`" class="ak-empty-row">
              <td colspan="5"><div class="ak-skeleton-line"></div></td>
            </tr>
          </tbody>
          <tbody v-else>
            <tr v-for="row in activeRows" :key="`${activeTab}-${row.id}`">
              <td>
                <a class="ak-url-cell" :href="row.url" target="_blank" rel="noopener noreferrer" :title="row.url">
                  {{ truncateUrl(row.url) }}
                </a>
              </td>
              <td>
                <a class="ak-mono" :href="row.shortUrl" target="_blank" rel="noopener noreferrer">{{ row.alias }}</a>
              </td>
              <td class="is-right is-numeric">{{ row.hits }}</td>
              <td :title="row.lastVisit || ''">{{ row.lastVisitAgo || '暂无访问' }}</td>
              <td class="is-right">
                <div class="ak-row-actions">
                  <RouterLink class="ak-btn is-secondary is-sm" :to="{ name: 'stats', params: { alias: row.alias } }">
                    <i class="ak-ico is-sm ak-ico-bar-chart" aria-hidden="true"></i>
                    查看统计
                  </RouterLink>
                </div>
              </td>
            </tr>
            <tr v-if="!activeRows.length" class="ak-empty-row">
              <td colspan="5">
                <div class="ak-empty" style="border: 0; background: transparent">
                  <div class="ak-empty-icon"><i class="ak-ico is-xl ak-ico-link" aria-hidden="true"></i></div>
                  <p class="ak-empty-title">暂无公开短链</p>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
