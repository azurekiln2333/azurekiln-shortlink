<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '@/api/client';

const route = useRoute();
const router = useRouter();

const alias = computed(() => String(route.params.alias || ''));
const password = ref('');
const showPassword = ref(false);
const submitting = ref(false);
const errorMessage = ref('');
const invalidFromQuery = computed(() => route.query.invalid === '1');

onMounted(() => {
  if (invalidFromQuery.value) {
    errorMessage.value = '密码不正确，请重新输入。';
  }
});

async function unlock(): Promise<void> {
  const pass = password.value;
  if (!pass) {
    errorMessage.value = '请输入链接密码。';
    return;
  }
  submitting.value = true;
  errorMessage.value = '';
  try {
    const res = await api.unlockProtectedLink(alias.value, pass);
    if (!res.splash) {
      window.location.href = res.url;
      return;
    }
    await router.replace({
      name: 'redirect-splash',
      params: { alias: alias.value },
      query: {
        target: res.url,
        wait: String(res.waitSeconds ?? 3),
      },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      errorMessage.value = '密码不正确，请重新输入。';
    } else {
      errorMessage.value = err instanceof Error ? err.message : '验证失败，请稍后重试。';
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <section class="ak-card">
      <div class="ak-card-head">
        <div>
          <p class="ak-eyebrow">Protected link</p>
          <h1 class="ak-card-title" style="font-size: 18px">请输入访问密码</h1>
        </div>
        <span class="ak-avatar" aria-hidden="true"><i class="ak-ico ak-ico-lock" aria-hidden="true"></i></span>
      </div>
      <div class="ak-card-body">
        <form class="ak-stack" @submit.prevent="unlock">
          <div class="ak-field">
            <label class="ak-label" for="txtpass">链接密码</label>
            <div class="ak-input-wrap has-trailing">
              <input
                id="txtpass"
                v-model="password"
                class="ak-input"
                :type="showPassword ? 'text' : 'password'"
                name="txtpass"
                required
                autofocus
                autocomplete="current-password"
                :class="{ 'is-invalid': errorMessage }"
                placeholder="请输入访问密码"
              />
              <span class="ak-input-trailing">
                <button
                  type="button"
                  class="ak-icon-btn is-sm"
                  :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                  @click="showPassword = !showPassword"
                >
                  <i class="ak-ico is-sm" :class="showPassword ? 'ak-ico-eye-off' : 'ak-ico-eye'" aria-hidden="true"></i>
                </button>
              </span>
            </div>
            <p class="ak-hint">短链「{{ alias }}」受密码保护，验证通过后将跳转到目标网址。</p>
          </div>

          <div v-if="errorMessage" class="ak-alert is-danger" role="alert">
            <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
            <span>{{ errorMessage }}</span>
          </div>

          <div class="ak-form-actions">
            <button type="submit" class="ak-btn is-primary" :disabled="submitting">
              <i
                class="ak-ico is-sm"
                :class="submitting ? 'ak-ico-loader ak-spin' : 'ak-ico-unlock'"
                aria-hidden="true"
              ></i>
              {{ submitting ? '正在验证…' : '继续访问' }}
            </button>
            <RouterLink class="ak-btn is-ghost" :to="{ name: 'home' }">返回首页</RouterLink>
          </div>
        </form>
      </div>
    </section>
  </div>
</template>
