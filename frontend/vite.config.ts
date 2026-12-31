import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';
import { defineConfig } from 'vite';

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:3000';

export default defineConfig(({ command }) => ({
  plugins: [
    {
      name: 'dev-element-plus-css',
      apply: 'serve',
      transform(code, id) {
        if (id.endsWith('/src/main.ts')) {
          return `import 'element-plus/dist/index.css';\n${code}`;
        }
      },
    },
    vue(),
    Components({
      resolvers: [
        ElementPlusResolver({
          importStyle: command === 'build' ? 'css' : false,
          directives: true,
        }),
      ],
      dts: false,
    }),
  ],
  optimizeDeps: {
    include: ['element-plus/es', '@element-plus/icons-vue'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vue-vendor': ['vue', 'vue-router', 'vue-i18n', 'pinia', 'axios'],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/admin-api': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/health': {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
  },
}));
