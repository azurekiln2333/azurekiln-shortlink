<script setup lang="ts">
import { RouterLink } from 'vue-router';
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Terms of service</p>
          <h1 class="ak-page-title">使用许可</h1>
        </div>
      </div>
    </header>

    <section class="ak-card">
      <div class="ak-card-body ak-prose">
        <h2>禁止内容</h2>
        <ul>
          <li>不得生成垃圾邮件、钓鱼或欺诈网站链接。</li>
          <li>不得生成病毒、恶意软件或其他危害用户设备的链接。</li>
          <li>不得生成违反法律法规或侵犯他人权益的链接。</li>
        </ul>
        <h2>服务说明</h2>
        <p>
          短链由用户创建，本站仅提供技术转发服务。对于违规链接，本站可以在不另行通知的情况下删除并限制相关访问。
        </p>
      </div>
      <div class="ak-card-foot">
        <div class="ak-form-actions">
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
            返回首页
          </RouterLink>
          <RouterLink class="ak-btn is-ghost" :to="{ name: 'contact' }">
            <i class="ak-ico is-sm ak-ico-mail" aria-hidden="true"></i>
            联系我们
          </RouterLink>
        </div>
      </div>
    </section>
  </div>
</template>
