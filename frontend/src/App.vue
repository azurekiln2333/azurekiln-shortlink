<script setup lang="ts">
import { ref } from 'vue';
import { RouterView } from 'vue-router';
import ToastStack from '@/components/common/ToastStack.vue';
import { getInjectedRedirectState } from '@/composables/useRedirectInjection';
import type { RedirectStatePayload } from '@/types/api';

// The server injects `window.__AK_REDIRECT__` for gated password, splash and
// hard-error responses. The payload is consumed once at boot and cached:
//  - password_required / splash: main.ts immediately routes to the matching
//    gate page (the payload stays live for that page to read).
//  - error: rendered in-place below so the HTTP status and ad2 slot are kept.
const injected = ref<RedirectStatePayload | null>(getInjectedRedirectState());
</script>

<template>
  <RouterView v-if="injected?.kind !== 'error'" />
  <main v-else class="ak-app is-public">
    <div class="ak-inset">
      <div class="ak-page ak-center-text" style="align-items: center; justify-content: center">
        <div class="ak-card" style="width: min(520px, 100%)">
          <div class="ak-card-body ak-stack">
            <div class="ak-empty-icon ak-mx-auto">
              <i class="ak-ico is-xl ak-ico-alert" aria-hidden="true"></i>
            </div>
            <h1 class="ak-page-title">无法完成访问</h1>
            <p class="ak-muted" role="alert">
              {{ injected.errorMessage || '访问该链接时发生错误，请稍后重试。' }}
            </p>
            <p v-if="injected.httpStatus" class="ak-hint ak-mono">HTTP {{ injected.httpStatus }}</p>
            <div v-if="injected.ads?.ad2" class="ak-ad-slot" v-html="injected.ads.ad2"></div>
            <a class="ak-btn is-primary" href="/">
              <i class="ak-ico ak-ico-arrow-left" aria-hidden="true"></i>
              返回首页
            </a>
          </div>
        </div>
      </div>
    </div>
  </main>
  <ToastStack />
</template>
