<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/api/client';
import { useAppState } from '@/composables/useAppState';

const route = useRoute();
const { state } = useAppState();

const alias = computed(() => String(route.params.alias || ''));
const ads = computed(() => state.data.ads);

const queryTarget = computed(() => (typeof route.query.target === 'string' ? route.query.target : ''));
const queryWait = computed(() => {
  const raw = typeof route.query.wait === 'string' ? Number(route.query.wait) : NaN;
  return Number.isFinite(raw) && raw >= 0 ? raw : 3;
});

const targetUrl = ref(queryTarget.value);
const totalSeconds = ref(queryWait.value);
const remaining = ref(queryWait.value);
const ad3 = ref(ads.value.ad3);
const ad4 = ref(ads.value.ad4);
const redirecting = ref(false);
let timer: number | null = null;

function go(): void {
  if (!targetUrl.value) return;
  redirecting.value = true;
  window.location.href = targetUrl.value;
}

function tick(): void {
  if (remaining.value <= 0) {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    go();
    return;
  }
  remaining.value -= 1;
  if (remaining.value <= 0) {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    go();
  }
}

async function hydrate(): Promise<void> {
  // The splash page may be reached by direct route (refresh) where the target
  // lives only in the unlocked redirect state endpoint; query provides the
  // fast path when arriving from PasswordGateView.
  if (targetUrl.value && queryWait.value) {
    startTimer();
    return;
  }
  try {
    const payload = await api.getRedirectState(alias.value);
    if (payload.kind === 'splash' && payload.targetUrl) {
      targetUrl.value = payload.targetUrl;
      totalSeconds.value = payload.waitSeconds ?? 3;
      remaining.value = totalSeconds.value;
      if (payload.ads?.ad3) ad3.value = payload.ads.ad3;
      if (payload.ads?.ad4) ad4.value = payload.ads.ad4;
      startTimer();
    }
  } catch {
    // leave the manual button visible; timer simply never starts
  }
}

function startTimer(): void {
  remaining.value = totalSeconds.value;
  if (remaining.value <= 0) {
    go();
    return;
  }
  if (timer !== null) window.clearInterval(timer);
  timer = window.setInterval(tick, 1000);
}

const statusText = computed(() => {
  if (redirecting.value) return '正在打开目标网址';
  if (remaining.value > 0) return '请稍候，即将自动跳转';
  return '正在打开目标网址';
});

onMounted(() => {
  void hydrate();
});

onBeforeUnmount(() => {
  if (timer !== null) window.clearInterval(timer);
});
</script>

<template>
  <div class="ak-shell-mid ak-stack" style="gap: 16px">
    <section class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <p class="ak-eyebrow">Preparing redirect</p>
        <h1 class="ak-page-title" style="font-size: 24px">即将跳转</h1>
        <p class="ak-muted">
          将在 <strong>{{ Math.max(0, remaining) }}</strong> 秒后自动跳转到目标网址。
        </p>
        <p class="ak-hint" role="status" id="redirect-status">{{ statusText }}</p>
        <div class="ak-form-actions" style="justify-content: center">
          <button type="button" class="ak-btn is-primary" :disabled="!targetUrl" @click="go">
            <i class="ak-ico is-sm ak-ico-external" aria-hidden="true"></i>
            立即跳转
          </button>
        </div>
      </div>
    </section>

    <div class="ak-grid-2">
      <section class="ak-card">
        <div class="ak-card-head"><h2 class="ak-card-title">广告</h2></div>
        <div class="ak-card-body">
          <div v-if="ad3" class="ak-ad-slot" v-html="ad3"></div>
          <div v-else class="ak-ad-slot ak-muted">广告位 ad3</div>
        </div>
      </section>
      <section class="ak-card">
        <div class="ak-card-head"><h2 class="ak-card-title">广告</h2></div>
        <div class="ak-card-body">
          <div v-if="ad4" class="ak-ad-slot" v-html="ad4"></div>
          <div v-else class="ak-ad-slot ak-muted">广告位 ad4</div>
        </div>
      </section>
    </div>
  </div>
</template>
