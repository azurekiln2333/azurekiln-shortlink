<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useAppState, useToast } from '@/composables/useAppState';

const { state } = useAppState();
const toast = useToast();

const siteUrl = computed(() =>
  (state.data.baseUrl || state.data.site.url || window.location.origin).replace(/\/+$/, '')
);

interface Snippet {
  title: string;
  language: string;
  code: string;
}

const snippets = computed<Snippet[]>(() => {
  const apiUrl = `${siteUrl.value}/api/v1/links`;
  const legacyUrl = `${siteUrl.value}/api.php`;
  return [
    {
      title: '基础创建（同源会话 + CSRF）',
      language: 'javascript',
      code: `const res = await fetch('${legacyUrl}', {
  method: 'POST',
  credentials: 'same-origin',
  headers: {
    'Content-Type': 'application/json',
    'X-CSRF-Token': csrfToken
  },
  body: JSON.stringify({ url: 'https://example.com', cust: 'docs' })
});
const data = await res.json();
console.log(data.shorturl, data.stats, data.longurl);`,
    },
    {
      title: '使用 API Key（Bearer）',
      language: 'bash',
      code: `curl -X POST '${apiUrl}' \\
  -H 'Authorization: Bearer ak_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' \\
  -H 'Content-Type: application/json' \\
  -d '{"url":"https://example.com","cust":"docs","pass":"secret"}'`,
    },
    {
      title: '批量创建（最多 50 条）',
      language: 'json',
      code: `{
  "urls": [
    { "url": "https://example.com/a", "cust": "a" },
    { "url": "https://example.com/b" }
  ]
}`,
    },
    {
      title: '带过期时间与点击上限',
      language: 'json',
      code: `{
  "url": "https://example.com/campaign",
  "cust": "campaign",
  "expires_at": "2026-12-31T23:59",
  "max_hits": 1000
}`,
    },
  ];
});

async function copySnippet(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success('代码已复制到剪贴板');
  } catch {
    toast.error('复制失败，请手动选择并复制');
  }
}
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">Developer API</p>
          <h1 class="ak-page-title">API 接口</h1>
        </div>
      </div>
      <div class="ak-page-actions">
        <RouterLink class="ak-btn is-secondary is-sm" :to="{ name: 'my-links' }">
          <i class="ak-ico is-sm ak-ico-key" aria-hidden="true"></i>
          管理 API Key
        </RouterLink>
      </div>
    </header>

    <section class="ak-card">
      <div class="ak-card-body ak-prose">
        <p>
          API 只对已通过管理员审核的 OAuth2 用户开放。浏览器会话请求必须携带 CSRF token；也可以在“我的短链”页面创建
          API Key，并使用 Bearer 认证。
        </p>

        <h2>请求地址</h2>
        <dl class="ak-detail-list">
          <div>
            <dt>推荐地址</dt>
            <dd>{{ siteUrl }}/api/v1/links</dd>
          </div>
          <div>
            <dt>兼容地址</dt>
            <dd>{{ siteUrl }}/api.php</dd>
          </div>
        </dl>

        <h2>基础创建</h2>
        <p>
          在同源页面中使用 <code>credentials: 'same-origin'</code>，并将首页表单中的
          <code>csrf_token</code> 作为 <code>X-CSRF-Token</code> 请求头发送。
        </p>
        <p>返回字段包括 <code>shorturl</code>、<code>stats</code> 和 <code>longurl</code>。</p>

        <h2>自定义后缀与密码</h2>
        <p>后缀只能使用字母、数字、下划线和短横线，密码可选。</p>

        <h2>API Key 与生命周期</h2>
        <p>
          请求头格式：<code>Authorization: Bearer ak_...</code>。API Key 只在创建时显示完整值，撤销后立即失效。创建参数还支持
          <code>expires_at</code> 与 <code>max_hits</code>。
        </p>

        <h2>批量创建</h2>
        <p>单次批量请求最多创建 50 条短链，<code>urls</code> 数组中的每项支持 <code>cust</code>、<code>pass</code> 等字段。</p>

        <h2>CORS 与限流</h2>
        <p>
          跨域调用必须把来源加入服务端的 <code>SHORTNY_API_ORIGINS</code> 白名单，不能使用通配符。创建请求超过限额会返回
          HTTP 429，未授权返回 HTTP 401。
        </p>
      </div>
    </section>

    <section v-for="snippet in snippets" :key="snippet.title" class="ak-card">
      <div class="ak-card-head">
        <h2 class="ak-card-title">{{ snippet.title }}</h2>
        <button type="button" class="ak-btn is-secondary is-sm" @click="copySnippet(snippet.code)">
          <i class="ak-ico is-sm ak-ico-copy" aria-hidden="true"></i>
          复制
        </button>
      </div>
      <div class="ak-card-body">
        <div class="ak-code-block">
          <div class="ak-code-head">
            <span>{{ snippet.language }}</span>
          </div>
          <pre><code>{{ snippet.code }}</code></pre>
        </div>
      </div>
    </section>

    <section class="ak-card is-subtle">
      <div class="ak-card-body ak-prose">
        <h2>错误码参考</h2>
        <ul>
          <li><code>400</code> 参数缺失或格式不正确。</li>
          <li><code>401</code> 未登录、API Key 无效或已撤销。</li>
          <li><code>403</code> 账号未通过审核或域名被禁止。</li>
          <li><code>429</code> 请求超过限流阈值，请稍后重试。</li>
          <li><code>500</code> 服务端处理失败，请联系管理员。</li>
        </ul>
      </div>
    </section>
  </div>
</template>
