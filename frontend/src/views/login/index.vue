<template>
  <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-200 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4">
    <div class="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200/80 dark:border-slate-800 p-8">
      <div class="text-center mb-6">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-600 text-white mb-3">
          <el-icon :size="24"><Platform /></el-icon>
        </div>
        <h1 class="text-2xl font-bold text-slate-800 dark:text-slate-100">RuoYi-Fastify-Pro</h1>
        <p class="text-sm text-slate-500 mt-1">多租户企业级全栈管理后台</p>
      </div>

      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="handleLogin">
        <el-form-item label="选择租户" prop="tenantId">
          <el-select v-model="form.tenantId" class="w-full" placeholder="请选择租户">
            <el-option v-for="t in tenants" :key="t.id" :label="`${t.name} (#${t.id})`" :value="String(t.id)" />
          </el-select>
        </el-form-item>

        <el-form-item label="用户名" prop="username">
          <el-input v-model="form.username" placeholder="请输入用户名" prefix-icon="User" autocomplete="username" />
        </el-form-item>

        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            placeholder="请输入密码"
            prefix-icon="Lock"
            autocomplete="current-password"
            @keyup.enter="handleLogin"
          />
        </el-form-item>

        <el-form-item v-if="captcha.enabled" label="图形验证码" prop="captchaCode">
          <div class="flex items-center gap-2 w-full">
            <el-input v-model="form.captchaCode" placeholder="输入计算结果" @keyup.enter="handleLogin" />
            <div
              class="shrink-0 h-[38px] rounded border border-slate-200 dark:border-slate-700 cursor-pointer overflow-hidden"
              title="点击刷新验证码"
              @click="loadCaptcha"
              v-html="captcha.svg"
            />
          </div>
        </el-form-item>

        <div class="flex items-center justify-between mb-4">
          <el-checkbox v-model="form.rememberMe">记住用户名</el-checkbox>
          <el-button v-if="isDev" type="primary" link size="small" @click="fillDevAccount">
            填入演示账号
          </el-button>
        </div>

        <el-button type="primary" native-type="submit" :loading="loading" class="w-full" size="large">
          登 录
        </el-button>
      </el-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { registerDynamicRoutes } from '@/router';
import { useAuthStore } from '@/store/modules/auth';
import { usePermissionStore } from '@/store/modules/permission';
import http from '@/utils/request';

interface TenantOption {
  id: number;
  name: string;
}

const isDev = import.meta.env.DEV;
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const permissionStore = usePermissionStore();

const formRef = ref<FormInstance>();
const loading = ref(false);
const tenants = ref<TenantOption[]>([{ id: 1, name: '默认租户' }]);
const captcha = reactive({ enabled: false, captchaId: '', svg: '' });

const form = reactive({
  tenantId: localStorage.getItem('tenantId') || '1',
  username: localStorage.getItem('remember.username') || '',
  password: '',
  captchaCode: '',
  rememberMe: Boolean(localStorage.getItem('remember.username')),
});

const rules: FormRules = {
  tenantId: [{ required: true, message: '请选择租户', trigger: 'change' }],
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
  captchaCode: [
    {
      validator: (_rule, val, cb) => {
        if (captcha.enabled && !String(val || '').trim()) {
          cb(new Error('请输入验证码'));
        } else {
          cb();
        }
      },
      trigger: 'blur',
    },
  ],
};

function fillDevAccount() {
  form.tenantId = '1';
  form.username = 'admin';
  form.password = 'admin123';
}

async function loadTenants() {
  try {
    const list = await http.get<TenantOption[]>('/system/tenant/simple-list');
    if (list.length > 0) tenants.value = list;
  } catch {
    // fallback default tenant 1
  }
}

async function loadCaptcha() {
  try {
    const data = await http.get<{ enabled: boolean; captchaId: string; svg: string }>('/system/auth/captcha');
    captcha.enabled = data.enabled;
    captcha.captchaId = data.captchaId;
    captcha.svg = data.svg;
    form.captchaCode = '';
  } catch {
    captcha.enabled = false;
  }
}

async function handleLogin() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;

  loading.value = true;
  try {
    const res = await http.post<{
      userId: number;
      accessToken: string;
      refreshToken: string;
      expiresTime: number;
    }>(
      '/system/auth/login',
      {
        username: form.username.trim(),
        password: form.password,
        ...(captcha.enabled ? { captchaId: captcha.captchaId, captchaCode: form.captchaCode.trim() } : {}),
      },
      { headers: { 'tenant-id': form.tenantId } }
    );

    authStore.setTenantId(form.tenantId);
    authStore.setTokens(res);

    if (form.rememberMe) {
      localStorage.setItem('remember.username', form.username.trim());
    } else {
      localStorage.removeItem('remember.username');
    }

    const permInfo = await permissionStore.fetchPermissionInfo();
    registerDynamicRoutes(permInfo.menus);

    ElMessage.success('登录成功');
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : '/dashboard';
    await router.replace(redirect);
  } catch {
    if (captcha.enabled) void loadCaptcha();
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void loadTenants();
  void loadCaptcha();
});
</script>
