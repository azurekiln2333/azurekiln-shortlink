<script setup lang="ts">
import { watch } from 'vue';
import { RouterLink } from 'vue-router';
import { lockModalScroll, useEscapeKey } from '@/composables/useModal';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

let releaseLock: (() => void) | null = null;

function syncLock(open: boolean): void {
  if (open && !releaseLock) {
    releaseLock = lockModalScroll();
  } else if (!open && releaseLock) {
    releaseLock();
    releaseLock = null;
  }
}

watch(
  () => props.open,
  (open) => syncLock(open),
  { immediate: true }
);

useEscapeKey(
  () => emit('close'),
  () => props.open
);

function onBackdropClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) {
    emit('close');
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="ak-modal-pop">
      <div
        v-if="open"
        class="ak-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bookmarklet-modal-title"
        @click="onBackdropClick"
      >
        <div class="ak-modal is-sm" @click.stop>
          <div class="ak-modal-head">
            <div class="ak-modal-titles">
              <h2 id="bookmarklet-modal-title" class="ak-modal-title">收藏夹快捷功能</h2>
              <p class="ak-modal-subtitle">把下面的短链入口存进浏览器书签栏，随时打开生成表单。</p>
            </div>
            <button type="button" class="ak-icon-btn is-sm" aria-label="关闭" @click="emit('close')">
              <i class="ak-ico is-sm ak-ico-x" aria-hidden="true"></i>
            </button>
          </div>
          <div class="ak-modal-body">
            <div class="ak-note">
              <p class="ak-note-title">使用须知</p>
              <p class="ak-note-sub">
                短链生成现在需要 OAuth2 登录，并通过管理员审核。审核通过后即可在首页表单生成短链。
              </p>
            </div>
            <dl class="ak-detail-list">
              <div>
                <dt>账号状态</dt>
                <dd>需审核通过</dd>
              </div>
              <div>
                <dt>登录方式</dt>
                <dd>OAuth2 统一身份认证</dd>
              </div>
            </dl>
          </div>
          <div class="ak-modal-foot">
            <button type="button" class="ak-btn is-ghost" @click="emit('close')">关闭</button>
            <RouterLink class="ak-btn is-primary" :to="{ name: 'account' }" @click="emit('close')">
              <i class="ak-ico is-sm ak-ico-user" aria-hidden="true"></i>
              打开用户账户
            </RouterLink>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
