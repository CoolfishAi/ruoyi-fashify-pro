<template>
  <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-200 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4">
    <div class="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200/80 dark:border-slate-800 p-8">
      <el-button
        class="!absolute top-4 right-4"
        text
        size="small"
        :aria-label="t('layout.switchLang')"
        @click="appStore.toggleLocale"
      >
        {{ appStore.locale === 'zh-CN' ? 'English' : '中文' }}
      </el-button>

      <div class="text-center mb-6">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-600 text-white mb-3">
          <el-icon :size="24"><Platform /></el-icon>
        </div>
        <h1 class="text-2xl font-bold text-slate-800 dark:text-slate-100">RuoYi-Fastify-Pro</h1>
        <p class="text-sm text-slate-500 mt-1">{{ t('login.subtitle') }}</p>
      </div>

      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="handleLogin">
        <el-form-item :label="t('login.tenant')" prop="tenantId">
          <el-select v-model="form.tenantId" class="w-full" :placeholder="t('login.tenantPlaceholder')">
            <el-option v-for="item in tenants" :key="item.id" :label="`${item.name} (#${item.id})`" :value="String(item.id)" />
          </el-select>
        </el-form-item>

        <el-form-item :label="t('login.username')" prop="username">
          <el-input v-model="form.username" :placeholder="t('login.usernamePlaceholder')" prefix-icon="User" autocomplete="username" />
        </el-form-item>

        <el-form-item :label="t('login.password')" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            :placeholder="t('login.passwordPlaceholder')"
            prefix-icon="Lock"
            autocomplete="current-password"
            @keyup.enter="handleLogin"
          />
        </el-form-item>

        <el-form-item v-if="captcha.enabled" :label="t('login.captcha')" prop="captchaCode">
          <div class="flex items-center gap-2 w-full">
            <el-input v-model="form.captchaCode" :placeholder="t('login.captchaPlaceholder')" @keyup.enter="handleLogin" />
            <div
              class="shrink-0 h-[38px] rounded border border-slate-200 dark:border-slate-700 cursor-pointer overflow-hidden"
              :title="t('login.captchaRefreshTitle')"
              @click="loadCaptcha"
              v-html="captcha.svg"
            />
          </div>
        </el-form-item>

        <el-form-item v-if="totpRequired" :label="t('login.totp')" prop="totpCode">
          <el-input
            v-model="form.totpCode"
            maxlength="6"
            :placeholder="t('login.totpPlaceholder')"
            prefix-icon="Key"
            autocomplete="one-time-code"
            @keyup.enter="handleLogin"
          />
        </el-form-item>

        <div class="flex items-center justify-between mb-4">
          <el-checkbox v-model="form.rememberMe">{{ t('login.rememberMe') }}</el-checkbox>
          <el-button v-if="isDev" type="primary" link size="small" @click="fillDevAccount">
            {{ t('login.fillDemo') }}
          </el-button>
        </div>

        <el-button type="primary" native-type="submit" :loading="loading" class="w-full" size="large">
          {{ t('login.submit') }}
        </el-button>
      </el-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import {
  BizApiError,
  getAdminApiSystemAuthCaptcha,
  getAdminApiSystemTenantGetIdByDomain,
  getAdminApiSystemTenantSimpleList,
  postAdminApiSystemAuthLogin,
  unwrapApi,
} from '@/api';
import { registerDynamicRoutes } from '@/router';
import { useAppStore } from '@/store/modules/app';
import { useAuthStore } from '@/store/modules/auth';
import { usePermissionStore } from '@/store/modules/permission';

interface TenantOption {
  id: number;
  name: string;
}

const isDev = import.meta.env.DEV;
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const permissionStore = usePermissionStore();

const formRef = ref<FormInstance>();
const loading = ref(false);
const totpRequired = ref(false);
const tenants = ref<TenantOption[]>([{ id: 1, name: '默认租户' }]);
const captcha = reactive({ enabled: false, captchaId: '', svg: '' });

const form = reactive({
  tenantId: localStorage.getItem('tenantId') || '1',
  username: localStorage.getItem('remember.username') || '',
  password: '',
  captchaCode: '',
  totpCode: '',
  rememberMe: Boolean(localStorage.getItem('remember.username')),
});

const rules = computed<FormRules>(() => ({
  tenantId: [{ required: true, message: t('login.ruleTenant'), trigger: 'change' }],
  username: [{ required: true, message: t('login.ruleUsername'), trigger: 'blur' }],
  password: [{ required: true, message: t('login.rulePassword'), trigger: 'blur' }],
  captchaCode: [
    {
      validator: (_rule, val, cb) => {
        if (captcha.enabled && !String(val || '').trim()) {
          cb(new Error(t('login.ruleCaptcha')));
        } else {
          cb();
        }
      },
      trigger: 'blur',
    },
  ],
  totpCode: [
    {
      validator: (_rule, val, cb) => {
        if (totpRequired.value && !/^\d{6}$/.test(String(val || '').trim())) {
          cb(new Error(t('login.totpPlaceholder')));
        } else {
          cb();
        }
      },
      trigger: 'blur',
    },
  ],
}));

function fillDevAccount() {
  form.tenantId = '1';
  form.username = 'admin';
  form.password = 'admin123';
}

async function loadTenants() {
  try {
    const list = await unwrapApi(getAdminApiSystemTenantSimpleList());
    if (list.length > 0) tenants.value = list;
  } catch {
    // fallback default tenant 1
  }
}

async function detectTenantByDomain() {
  if (localStorage.getItem('tenantId')) return;
  const host = window.location.hostname;
  if (!host || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return;
  try {
    const res = await unwrapApi(getAdminApiSystemTenantGetIdByDomain({ domain: host }));
    if (res.id) {
      form.tenantId = String(res.id);
    }
  } catch {
    // domain not mapped to a specific tenant
  }
}

async function loadCaptcha() {
  try {
    const data = await unwrapApi(getAdminApiSystemAuthCaptcha());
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
    const res = await unwrapApi(
      postAdminApiSystemAuthLogin(
        {
          username: form.username.trim(),
          password: form.password,
          ...(captcha.enabled ? { captchaId: captcha.captchaId, captchaCode: form.captchaCode.trim() } : {}),
          ...(form.totpCode.trim() ? { totpCode: form.totpCode.trim() } : {}),
        },
        { headers: { 'tenant-id': form.tenantId } }
      )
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

    ElMessage.success(t('login.success'));
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : '/dashboard';
    await router.replace(redirect);
  } catch (err) {
    if (err instanceof BizApiError && err.code === 1002000007) {
      totpRequired.value = true;
      ElMessage.info(t('login.totpRequiredHint'));
    }
    if (captcha.enabled) void loadCaptcha();
  } finally {
    loading.value = false;
  }
}

watch(
  () => [form.tenantId, form.username],
  () => {
    if (totpRequired.value) {
      totpRequired.value = false;
      form.totpCode = '';
    }
  }
);

onMounted(() => {
  void loadTenants();
  void detectTenantByDomain();
  void loadCaptcha();
});
</script>
