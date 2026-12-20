<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { api } from '@/api/client';
import DonutChart from '@/components/charts/DonutChart.vue';
import LineChart from '@/components/charts/LineChart.vue';
import CopyField from '@/components/common/CopyField.vue';
import StatusBadge from '@/components/common/StatusBadge.vue';
import type { BreakdownItem, LinkStatsResponse } from '@/types/api';

const route = useRoute();
const alias = computed(() => String(route.params.alias || ''));

const loading = ref(true);
const loadError = ref('');
const stats = ref<LinkStatsResponse | null>(null);

const effectiveStatusLabel: Record<string, string> = {
  active: '正常',
  paused: '已暂停',
  expired: '已过期',
  limit_reached: '已达点击上限',
};

const effectiveStatusTone: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  active: 'success',
  paused: 'warning',
  expired: 'danger',
  limit_reached: 'danger',
};

const shortUrl = computed(() => stats.value?.shortUrl || '');
const statsUrl = computed(() => stats.value?.statsUrl || '');
const qrUrl = computed(
  () => stats.value?.qrUrl || `/api/qr?text=${encodeURIComponent(shortUrl.value)}&size=220`
);

const dailyPoints = computed(() =>
  (stats.value?.analytics.daily || []).map((point) => ({ label: point.day, value: point.count }))
);

function toDonut(items: BreakdownItem[]) {
  return items.map((item) => ({ label: item.label || '未知', value: item.count }));
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    stats.value = await api.getLinkStats(alias.value);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载短链统计失败';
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
          <p class="ak-eyebrow">Link analytics</p>
          <h1 class="ak-page-title">短链统计</h1>
        </div>
      </div>
      <div class="ak-page-actions">
        <RouterLink class="ak-btn is-ghost is-sm" :to="{ name: 'statics' }">
          <i class="ak-ico is-sm ak-ico-list" aria-hidden="true"></i>
          公开统计
        </RouterLink>
        <button type="button" class="ak-btn is-secondary is-sm" :disabled="loading" @click="load">
          <i class="ak-ico is-sm ak-ico-refresh" :class="{ 'ak-spin': loading }" aria-hidden="true"></i>
          刷新
        </button>
      </div>
    </header>

    <div v-if="loading && !stats" class="ak-card">
      <div class="ak-card-body ak-stack">
        <div class="ak-skeleton-line" style="width: 38%"></div>
        <div class="ak-skeleton-line" style="width: 64%"></div>
        <div class="ak-skeleton-line" style="width: 52%"></div>
      </div>
    </div>

    <div v-else-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
      <span>{{ loadError }}</span>
      <button type="button" class="ak-link" @click="load">重试</button>
    </div>

    <template v-else-if="stats">
      <section class="ak-card">
        <div class="ak-card-head">
          <div>
            <h2 class="ak-card-title">短链信息</h2>
            <p class="ak-hint">别名 <code>{{ stats.alias }}</code></p>
          </div>
          <StatusBadge :tone="effectiveStatusTone[stats.effectiveStatus] || 'neutral'" :label="effectiveStatusLabel[stats.effectiveStatus] || stats.effectiveStatus" dot />
        </div>
        <div class="ak-card-body ak-stack">
          <CopyField :value="shortUrl" label="短链地址" monospace />
          <div class="ak-form-actions">
            <a class="ak-btn is-primary is-sm" :href="shortUrl" target="_blank" rel="noopener noreferrer">
              <i class="ak-ico is-sm ak-ico-external" aria-hidden="true"></i>
              打开短链
            </a>
            <CopyField :value="statsUrl" label="统计链接" monospace />
          </div>
          <p class="ak-hint">
            统计链接：
            <a :href="statsUrl">{{ statsUrl }}</a>
          </p>
        </div>
      </section>

      <div class="ak-grid-2">
        <section class="ak-card">
          <div class="ak-card-head"><h2 class="ak-card-title">短链二维码</h2></div>
          <div class="ak-card-body">
            <div class="ak-qr-card">
              <img :src="qrUrl" alt="短链二维码" width="220" height="220" />
            </div>
          </div>
        </section>

        <section class="ak-card">
          <div class="ak-card-head"><h2 class="ak-card-title">访问数据</h2></div>
          <div class="ak-card-body">
            <dl class="ak-detail-list">
              <div>
                <dt>总点击量</dt>
                <dd>{{ stats.hits }}</dd>
              </div>
              <div>
                <dt>近 30 天可分析点击</dt>
                <dd>{{ stats.analytics.totalClicks30d }}</dd>
              </div>
              <div>
                <dt>状态</dt>
                <dd>
                  <StatusBadge :tone="effectiveStatusTone[stats.effectiveStatus] || 'neutral'" :label="effectiveStatusLabel[stats.effectiveStatus] || stats.effectiveStatus" />
                </dd>
              </div>
              <div>
                <dt>最后访问</dt>
                <dd :title="stats.lastVisit || ''">{{ stats.lastVisitAgo || '暂无访问' }}</dd>
              </div>
              <div>
                <dt>创建日期</dt>
                <dd>{{ stats.date }}</dd>
              </div>
              <div>
                <dt>过期时间</dt>
                <dd>{{ stats.expiresAt || '—' }}</dd>
              </div>
              <div>
                <dt>点击上限</dt>
                <dd>{{ stats.maxHits === null ? '不限点击' : stats.maxHits }}</dd>
              </div>
              <div v-if="stats.hasPassword">
                <dt>密码保护</dt>
                <dd>已启用</dd>
              </div>
            </dl>
          </div>
        </section>
      </div>

      <section class="ak-card">
        <div class="ak-card-head">
          <div>
            <p class="ak-eyebrow">Last 30 days</p>
            <h2 class="ak-card-title">访问分析</h2>
          </div>
          <span class="ak-hint">不保存明文 IP</span>
        </div>
        <div class="ak-card-body ak-stack" style="gap: 16px">
          <LineChart
            title="每日点击"
            :points="dailyPoints"
            unit="次"
            empty-text="暂无分析数据"
          />

          <div class="ak-grid-2">
            <DonutChart
              title="来源"
              :items="toDonut(stats.analytics.referrers)"
              total-label="次来源点击"
              empty-text="暂无来源数据"
            />
            <DonutChart
              title="设备"
              :items="toDonut(stats.analytics.devices)"
              total-label="次设备点击"
              empty-text="暂无设备数据"
            />
            <DonutChart
              title="浏览器"
              :items="toDonut(stats.analytics.browsers)"
              total-label="次浏览器点击"
              empty-text="暂无浏览器数据"
            />
            <DonutChart
              title="操作系统"
              :items="toDonut(stats.analytics.operatingSystems)"
              total-label="次系统点击"
              empty-text="暂无系统数据"
            />
          </div>

          <div class="ak-card" style="background: var(--ak-surface-2)">
            <div class="ak-card-head">
              <h3 class="ak-card-title">近 30 天明细</h3>
            </div>
            <div class="ak-table-scroll">
              <table class="ak-table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th class="is-right">点击</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="point in stats.analytics.daily" :key="point.day">
                    <td class="ak-mono">{{ point.day }}</td>
                    <td class="is-right is-numeric">{{ point.count }}</td>
                  </tr>
                  <tr v-if="!stats.analytics.daily.length" class="ak-empty-row">
                    <td colspan="2" class="ak-center-text ak-muted">暂无分析数据</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </template>

    <div v-else class="ak-empty">
      <div class="ak-empty-icon"><i class="ak-ico is-xl ak-ico-search" aria-hidden="true"></i></div>
      <p class="ak-empty-title">找不到您跳转的链接</p>
      <RouterLink class="ak-btn is-primary is-sm" :to="{ name: 'home' }">
        <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
        返回首页
      </RouterLink>
    </div>
  </div>
</template>
