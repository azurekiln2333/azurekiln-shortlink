import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import './styles/app.css';

const app = createApp(App);
app.use(router);
app.mount('#app');

requestAnimationFrame(() => {
  document.body.classList.remove('ak-no-anim');
});
