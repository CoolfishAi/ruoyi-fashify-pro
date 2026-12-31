<template>
  <div class="min-h-screen flex items-center justify-center bg-slate-100">
    <el-card class="w-full max-w-md shadow-lg">
      <template #header>
        <div class="text-center font-bold text-xl text-slate-800">RuoYi-Fastify-Pro 登录</div>
      </template>

      <el-form :model="form" label-position="top" @submit.prevent="handleLogin">
        <el-form-item label="租户编号">
          <el-input v-model="form.tenantId" placeholder="默认 1" />
        </el-form-item>
        <el-form-item label="账号">
          <el-input v-model="form.username" placeholder="请输入账号" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="form.password" type="password" show-password placeholder="请输入密码" />
        </el-form-item>
        <el-button type="primary" class="w-full mt-2" :loading="loading" native-type="submit">
          登 录
        </el-button>
      </el-form>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import request from '@/utils/request';

const router = useRouter();
const loading = ref(false);
const form = reactive({
  tenantId: '1',
  username: 'admin',
  password: 'admin123',
});

async function handleLogin() {
  loading.value = true;
  try {
    localStorage.setItem('tenantId', form.tenantId || '1');
    const data = await request.post<any, { accessToken: string }>('/system/auth/login', {
      username: form.username,
      password: form.password,
    });
    localStorage.setItem('accessToken', data.accessToken);
    localStorage.setItem('username', form.username);
    ElMessage.success('登录成功');
    void router.push('/');
  } finally {
    loading.value = false;
  }
}
</script>
