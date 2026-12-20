<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';

type InstallOption = 0 | 1;

const loadingStatus = ref(true);
const statusError = ref('');
const locked = ref(false);

const option = ref<InstallOption | null>(null);
const form = reactive({
  dbhost: '',
  dbuser: '',
  dbpass: '',
  dbname: '',
});

const submitting = ref(false);
const result = ref<{ success: boolean; code: number; message: string } | null>(null);
const resultMessage = ref('');
const succeeded = ref(false);

const canEdit = computed(() => option.value !== null && !submitting.value);

const errorMessages: Record<number, string> = {
  2002: '主机名无效。',
  1045: '无效的用户名或密码。',
  1049: '数据库名称无效。',
  400: '提交无效或已过期，请检查内容后重试。',
  403: '安装已被锁定，无法重复执行。',
  405: '请求方法不允许。',
  5000: '安装失败，请检查数据库配置、权限和 SQL 文件。',
};

const notice = computed(() => {
  if (option.value === null) return '请先选择安装或升级。';
  return option.value === 1
    ? '升级会保留现有数据，请确认数据库信息正确。'
    : '安装需要一个空数据库以及对应的用户名和密码。';
});

function selectOption(next: InstallOption): void {
  option.value = next;
  result.value = null;
  resultMessage.value = '';
  succeeded.value = false;
}

async function loadStatus(): Promise<void> {
  loadingStatus.value = true;
  statusError.value = '';
  try {
    const res = await api.getInstallStatus();
    locked.value = res.locked;
  } catch (err) {
    statusError.value = err instanceof Error ? err.message : '无法获取安装状态';
  } finally {
    loadingStatus.value = false;
  }
}

async function submit(): Promise<void> {
  if (option.value === null) return;
  submitting.value = true;
  result.value = null;
  resultMessage.value = '';
  try {
    const res = await api.runInstall({
      dbhost: form.dbhost.trim(),
      dbuser: form.dbuser.trim(),
      dbpass: form.dbpass,
      dbname: form.dbname.trim(),
      option: option.value,
    });
    result.value = res;
    if (res.success || res.code === 0) {
      succeeded.value = true;
      resultMessage.value =
        option.value === 1
          ? '升级成功，现在可以删除安装文件夹。升级后请检查管理面板设置。'
          : '安装成功，现在可以删除安装文件夹，然后进入管理面板完成初始配置。';
    } else {
      resultMessage.value = errorMessages[res.code] || res.message || `安装失败。错误码：${res.code}`;
    }
  } catch (err) {
    resultMessage.value = err instanceof Error ? err.message : '安装请求失败，请检查网络或服务状态。';
  } finally {
    submitting.value = false;
  }
}

onMounted(loadStatus);
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Setup</p>
          <h1 class="ak-page-title">安装或升级</h1>
        </div>
      </div>
      <div class="ak-page-actions">
        <RouterLink class="ak-btn is-ghost is-sm" :to="{ name: 'home' }">
          <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
          返回首页
        </RouterLink>
      </div>
    </header>

    <div v-if="loadingStatus" class="ak-card">
      <div class="ak-card-body ak-stack">
        <div class="ak-skeleton-line" style="width: 42%"></div>
        <div class="ak-skeleton-line" style="width: 66%"></div>
      </div>
    </div>

    <div v-else-if="statusError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
      <span>{{ statusError }}</span>
      <button type="button" class="ak-link" @click="loadStatus">重试</button>
    </div>

    <section v-else-if="locked" class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto" style="background: var(--ak-warning-soft); color: var(--ak-warning)">
          <i class="ak-ico is-xl ak-ico-lock" aria-hidden="true"></i>
        </div>
        <h2 class="ak-card-title">安装程序已锁定</h2>
        <p class="ak-muted">
          检测到服务端已设置 <code>APP_INSTALL_LOCK=1</code>，安装与升级入口已被锁定。
        </p>
        <p class="ak-hint">如确需重新安装或升级，请先在服务端环境中移除该变量并重启服务。</p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
            返回首页
          </RouterLink>
        </div>
      </div>
    </section>

    <template v-else>
      <p class="ak-muted">
        请先在根目录 config.php 填写数据库和 OAuth2 配置，再使用相同的数据库信息安装或升级。完成后请删除 install 文件夹。
      </p>

      <section v-if="succeeded" class="ak-card">
        <div class="ak-card-body ak-stack ak-center-text">
          <div class="ak-empty-icon ak-mx-auto" style="background: var(--ak-success-soft); color: var(--ak-success)">
            <i class="ak-ico is-xl ak-ico-check-circle" aria-hidden="true"></i>
          </div>
          <h2 class="ak-card-title">{{ option === 1 ? '升级成功' : '安装成功' }}</h2>
          <p class="ak-muted">{{ resultMessage }}</p>
          <div class="ak-form-actions" style="justify-content: center">
            <RouterLink class="ak-btn is-primary" :to="{ name: 'admin-settings' }">
              <i class="ak-ico is-sm ak-ico-dashboard" aria-hidden="true"></i>
              进入管理面板
            </RouterLink>
            <RouterLink class="ak-btn is-secondary" :to="{ name: 'home' }">返回首页</RouterLink>
          </div>
        </div>
      </section>

      <section v-else class="ak-card">
        <div class="ak-card-head">
          <h2 class="ak-card-title">选择安装模式</h2>
        </div>
        <div class="ak-card-body ak-stack" style="gap: 14px">
          <div class="ak-segmented" role="group" aria-label="安装模式">
            <button
              type="button"
              :class="{ 'is-active': option === 0 }"
              :aria-pressed="option === 0"
              :disabled="submitting"
              @click="selectOption(0)"
            >
              <i class="ak-ico is-sm ak-ico-download" aria-hidden="true"></i>
              安装
            </button>
            <button
              type="button"
              :class="{ 'is-active': option === 1 }"
              :aria-pressed="option === 1"
              :disabled="submitting"
              @click="selectOption(1)"
            >
              <i class="ak-ico is-sm ak-ico-upload" aria-hidden="true"></i>
              升级
            </button>
          </div>

          <form class="ak-stack" style="gap: 14px" autocomplete="off" @submit.prevent="submit">
            <p class="ak-hint" role="status">{{ notice }}</p>

            <div class="ak-grid-2">
              <div class="ak-field">
                <label class="ak-label" for="dbhost">数据库主机地址</label>
                <input
                  id="dbhost"
                  v-model="form.dbhost"
                  class="ak-input"
                  type="text"
                  placeholder="例如 127.0.0.1"
                  required
                  :disabled="!canEdit"
                />
              </div>
              <div class="ak-field">
                <label class="ak-label" for="dbuser">数据库用户名</label>
                <input
                  id="dbuser"
                  v-model="form.dbuser"
                  class="ak-input"
                  type="text"
                  placeholder="数据库用户名"
                  required
                  :disabled="!canEdit"
                />
              </div>
              <div class="ak-field">
                <label class="ak-label" for="dbpass">数据库密码</label>
                <input
                  id="dbpass"
                  v-model="form.dbpass"
                  class="ak-input"
                  type="password"
                  placeholder="数据库密码"
                  :disabled="!canEdit"
                />
              </div>
              <div class="ak-field">
                <label class="ak-label" for="dbname">数据库名称</label>
                <input
                  id="dbname"
                  v-model="form.dbname"
                  class="ak-input"
                  type="text"
                  placeholder="数据库名称"
                  required
                  :disabled="!canEdit"
                />
              </div>
            </div>

            <div v-if="resultMessage && result" class="ak-alert" :class="result.success ? 'is-warning' : 'is-danger'" role="alert">
              <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
              <span>{{ resultMessage }}<template v-if="result.code">（错误码：{{ result.code }}）</template></span>
            </div>

            <div class="ak-form-actions">
              <button type="submit" class="ak-btn is-primary" :disabled="!canEdit">
                <i
                  class="ak-ico is-sm"
                  :class="submitting ? 'ak-ico-loader ak-spin' : 'ak-ico-play'"
                  aria-hidden="true"
                ></i>
                {{ submitting ? '正在执行…' : '提交配置' }}
              </button>
            </div>
          </form>
        </div>
      </section>
    </template>
  </div>
</template>
