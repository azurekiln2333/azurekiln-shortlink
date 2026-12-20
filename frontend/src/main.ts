import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { applyTheme, useTheme } from './composables/useAppState';
import { getInjectedRedirectState } from './composables/useRedirectInjection';
import './styles/app.css';

const injected = getInjectedRedirectState();
const app = createApp(App);

// Restore the persisted theme before the first paint so there is no flash.
const { themeMode } = useTheme();
applyTheme(themeMode.value);

app.use(router);

function mount(): void {
  app.mount('#app');
  requestAnimationFrame(() => {
    document.body.classList.remove('ak-no-anim');
  });
}

if (injected && injected.kind !== 'error') {
  // The server rendered the SPA shell for a gated short link. Redirect to the
  // matching gate page before mounting so there is no flash of the 404 view,
  // while the injected payload remains readable for the target page.
  const alias = encodeURIComponent(injected.alias || '');
  const routeName = injected.kind === 'password_required' ? 'redirect-password' : 'redirect-splash';
  const query: Record<string, string> = {};
  if (injected.kind === 'password_required' && injected.invalidPassword) {
    query.invalid = '1';
  }
  router
    .isReady()
    .catch(() => undefined)
    .then(() => router.replace({ name: routeName, params: { alias }, query }))
    .catch(() => undefined)
    .finally(mount);
} else {
  mount();
}
