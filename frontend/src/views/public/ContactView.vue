<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';
import { useAppState } from '@/composables/useAppState';

const { state } = useAppState();

const form = reactive({ name: '', email: '', message: '' });
const submitting = ref(false);
const submitted = ref(false);
const errorMessage = ref('');

const contactEmail = computed(() => state.data.site.email || '');

async function submit(): Promise<void> {
  errorMessage.value = '';
  const name = form.name.trim();
  const email = form.email.trim();
  const message = form.message.trim();
  if (!name || name.length > 100) {
    errorMessage.value = '请填写姓名（不超过 100 个字符）。';
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    errorMessage.value = '请填写有效的邮箱地址。';
    return;
  }
  if (!message || message.length > 5000) {
    errorMessage.value = '请填写信息内容（不超过 5000 个字符）。';
    return;
  }
  submitting.value = true;
  try {
    await api.submitContact({ name, email, message });
    submitted.value = true;
    form.name = '';
    form.email = '';
    form.message = '';
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '提交失败，请稍后重试。';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Contact AzureKiln Link</p>
          <h1 class="ak-page-title">联系我们</h1>
        </div>
      </div>
    </header>

    <section v-if="submitted" class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto" style="background: var(--ak-success-soft); color: var(--ak-success)">
          <i class="ak-ico is-xl ak-ico-check-circle" aria-hidden="true"></i>
        </div>
        <h2 class="ak-page-title" style="font-size: 20px">消息已提交</h2>
        <p class="ak-muted">感谢你的反馈，我们会尽快查看。</p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
            返回首页
          </RouterLink>
          <button type="button" class="ak-btn is-secondary" @click="submitted = false">再次留言</button>
        </div>
      </div>
    </section>

    <template v-else>
      <p class="ak-muted">如果你发现了问题或需要联系管理员，可以通过下面的表单发送消息。</p>

      <section class="ak-card">
        <div class="ak-card-body">
          <form class="ak-stack" style="gap: 14px" @submit.prevent="submit">
            <div class="ak-grid-2">
              <div class="ak-field">
                <label class="ak-label" for="contact-name">姓名</label>
                <input
                  id="contact-name"
                  v-model="form.name"
                  class="ak-input"
                  type="text"
                  maxlength="100"
                  placeholder="请输入你的名字"
                  required
                  autocomplete="name"
                />
              </div>
              <div class="ak-field">
                <label class="ak-label" for="contact-email">你的邮件</label>
                <input
                  id="contact-email"
                  v-model="form.email"
                  class="ak-input"
                  type="email"
                  maxlength="255"
                  placeholder="请输入你的邮件"
                  required
                  autocomplete="email"
                />
              </div>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="contact-message">你的信息</label>
              <textarea
                id="contact-message"
                v-model="form.message"
                class="ak-textarea"
                rows="7"
                maxlength="5000"
                placeholder="请在此处输入您的消息"
                required
              ></textarea>
              <p class="ak-hint">{{ form.message.length }} / 5000</p>
            </div>

            <div v-if="errorMessage" class="ak-alert is-danger" role="alert">
              <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
              <span>{{ errorMessage }}</span>
            </div>

            <div class="ak-form-actions">
              <button type="submit" class="ak-btn is-primary" :disabled="submitting">
                <i
                  class="ak-ico is-sm"
                  :class="submitting ? 'ak-ico-loader ak-spin' : 'ak-ico-mail'"
                  aria-hidden="true"
                ></i>
                {{ submitting ? '正在提交…' : '提交消息' }}
              </button>
              <span v-if="contactEmail" class="ak-hint">或直接发送邮件至 {{ contactEmail }}</span>
            </div>
          </form>
        </div>
      </section>
    </template>
  </div>
</template>
