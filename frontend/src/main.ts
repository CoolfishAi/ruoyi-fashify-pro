import * as ElementPlusIconsVue from '@element-plus/icons-vue';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { registerPermissionDirectives } from './directives/permission';
import router from './router';
import './router/guard';
import './styles/index.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);
app.use(ElementPlus);
registerPermissionDirectives(app);

for (const [name, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(name, component);
}

router.isReady().then(() => {
  app.mount('#app');
});
