import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import './styles/index.css';

import App from './App.vue';
import router from './router';
import './router/guard';

async function bootstrap() {
  const app = createApp(App);
  app.use(createPinia());
  app.use(router);
  app.use(ElementPlus);

  await router.isReady();
  app.mount('#app');
}

void bootstrap();
