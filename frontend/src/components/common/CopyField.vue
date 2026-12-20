<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useToast } from '@/composables/useAppState';

const props = defineProps<{
  value: string;
  label?: string;
  monospace?: boolean;
}>();

const toast = useToast();
const copied = ref(false);
let resetTimer: number | null = null;

async function copy(): Promise<void> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(props.value);
    } else {
      // Fallback for non-secure contexts (local HTTP preview).
      const helper = document.createElement('textarea');
      helper.value = props.value;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      document.body.removeChild(helper);
    }
    copied.value = true;
    toast.success('已复制到剪贴板');
    if (resetTimer !== null) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      copied.value = false;
    }, 1600);
  } catch {
    toast.error('复制失败，请手动选择并复制');
  }
}

function selectAll(event: FocusEvent): void {
  const input = event.target as HTMLInputElement | null;
  input?.select();
}

onBeforeUnmount(() => {
  if (resetTimer !== null) window.clearTimeout(resetTimer);
});
</script>

<template>
  <div class="ak-input-affix">
    <input
      class="ak-input"
      :class="{ 'is-mono': monospace }"
      readonly
      :value="value"
      :aria-label="label || '可复制内容'"
      @focus="selectAll"
    />
    <button type="button" class="ak-btn" :class="copied ? 'is-secondary' : 'is-primary'" @click="copy">
      <i class="ak-ico is-sm" :class="copied ? 'ak-ico-check' : 'ak-ico-copy'" aria-hidden="true"></i>
      {{ copied ? '已复制' : '复制' }}
    </button>
  </div>
</template>
