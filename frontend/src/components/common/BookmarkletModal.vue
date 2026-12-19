<script setup lang="ts">
defineProps<{ open: boolean }>();
defineEmits<{ close: [] }>();
</script>

<template>
  <div v-if="open" class="ak-modal-backdrop" role="dialog" aria-modal="true">
    <div class="ak-modal is-sm">
      <div class="ak-modal-head">
        <div class="ak-modal-titles"><h2 class="ak-modal-title">收藏夹快捷功能</h2></div>
        <button type="button" class="ak-icon-btn is-sm" aria-label="关闭" @click="$emit('close')">
          <i class="ak-ico ak-ico-x" aria-hidden="true"></i>
        </button>
      </div>
      <div class="ak-modal-body">
        <p>短链生成现在需要 OAuth2 登录，并通过管理员审核。</p>
      </div>
    </div>
  </div>
</template>
