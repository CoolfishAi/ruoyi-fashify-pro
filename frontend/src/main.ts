import 'element-plus/es/components/base/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/notification/style/css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { registerPermissionDirectives } from './directives/permission';
import { i18n } from './locales';
import router from './router';
import './router/guard';
import './styles/index.css';
import { registerAppIcons } from './utils/icons';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(i18n);
app.use(router);
registerPermissionDirectives(app);
registerAppIcons(app);

router.isReady().then(() => {
  app.mount('#app');
});
