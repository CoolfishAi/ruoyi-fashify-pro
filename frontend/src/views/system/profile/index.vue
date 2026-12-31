<template>
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
    <div class="bg-white dark:bg-slate-900 rounded-xl p-6 shadow-sm border border-slate-200/70 dark:border-slate-800 flex flex-col items-center">
      <el-avatar :size="88" :src="profileForm.avatar || undefined" class="mb-3">
        {{ (profileForm.nickname || profileInfo.username || 'U').slice(0, 1).toUpperCase() }}
      </el-avatar>
      <div class="text-lg font-semibold">{{ profileForm.nickname }}</div>
      <div class="text-xs text-slate-400 mt-0.5">@{{ profileInfo.username }} · {{ profileInfo.deptName || '未分配部门' }}</div>
      <div class="flex flex-wrap gap-1.5 justify-center mt-3">
        <el-tag v-for="r in profileInfo.roles" :key="r" size="small">{{ r }}</el-tag>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-2 mt-4">
        <el-upload :show-file-list="false" accept="image/png,image/jpeg,image/webp,image/gif" :http-request="handleAvatarUpload">
          <el-button size="small" type="primary" :loading="uploadingAvatar">上传头像</el-button>
        </el-upload>
        <el-button v-hasPermi="'infra:file:query'" size="small" @click="fileSpaceOpen = true">从文件空间更换头像</el-button>
      </div>
    </div>

    <div class="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl p-6 shadow-sm border border-slate-200/70 dark:border-slate-800">
      <el-tabs v-model="activeTab">
        <el-tab-pane label="基本资料" name="basic">
          <el-form ref="profileRef" :model="profileForm" :rules="profileRules" label-width="90px" class="max-w-lg mt-2">
            <el-form-item label="昵称" prop="nickname">
              <el-input v-model="profileForm.nickname" />
            </el-form-item>
            <el-form-item label="手机号" prop="mobile">
              <el-input v-model="profileForm.mobile" />
            </el-form-item>
            <el-form-item label="邮箱" prop="email">
              <el-input v-model="profileForm.email" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="savingProfile" @click="saveProfile">保存资料</el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="修改密码" name="password">
          <el-form ref="pwdRef" :model="pwdForm" :rules="pwdRules" label-width="90px" class="max-w-lg mt-2">
            <el-form-item label="原密码" prop="oldPassword">
              <el-input v-model="pwdForm.oldPassword" type="password" show-password />
            </el-form-item>
            <el-form-item label="新密码" prop="newPassword">
              <el-input v-model="pwdForm.newPassword" type="password" show-password />
            </el-form-item>
            <el-form-item label="确认密码" prop="confirmPassword">
              <el-input v-model="pwdForm.confirmPassword" type="password" show-password />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="savingPwd" @click="savePassword">更新密码</el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </div>

    <FileSpaceDialog v-model="fileSpaceOpen" default-folder="avatar" @select="onAvatarSelect" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, type FormInstance, type FormRules, type UploadRequestOptions } from 'element-plus';
import {
  getAdminApiSystemUserProfile,
  putAdminApiSystemUserProfile,
  putAdminApiSystemUserProfilePassword,
  unwrapApi,
} from '@/api';
import FileSpaceDialog, { type FileSpaceItem } from '@/components/FileSpaceDialog.vue';
import { usePermissionStore } from '@/store/modules/permission';
import { uploadMultipart } from '@/utils/request';

const permissionStore = usePermissionStore();
const activeTab = ref('basic');
const fileSpaceOpen = ref(false);
const uploadingAvatar = ref(false);
const savingProfile = ref(false);
const savingPwd = ref(false);
const profileRef = ref<FormInstance>();
const pwdRef = ref<FormInstance>();

const profileInfo = reactive({ username: '', deptName: '', roles: [] as string[] });
const profileForm = reactive({ nickname: '', mobile: '', email: '', avatar: '' });
const pwdForm = reactive({ oldPassword: '', newPassword: '', confirmPassword: '' });

const profileRules: FormRules = {
  nickname: [{ required: true, message: '请输入昵称', trigger: 'blur' }],
};

const pwdRules: FormRules = {
  oldPassword: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [{ required: true, min: 6, message: '新密码至少 6 位', trigger: 'blur' }],
  confirmPassword: [
    {
      validator: (_rule, val, cb) => {
        if (val !== pwdForm.newPassword) cb(new Error('两次输入密码不一致'));
        else cb();
      },
      trigger: 'blur',
    },
  ],
};

async function loadProfile() {
  const data = await unwrapApi(getAdminApiSystemUserProfile());
  profileInfo.username = data.username;
  profileInfo.deptName = data.deptName;
  profileInfo.roles = data.roles;
  profileForm.nickname = data.nickname;
  profileForm.mobile = data.mobile;
  profileForm.email = data.email;
  profileForm.avatar = data.avatar;
}

function onAvatarSelect(file: FileSpaceItem) {
  profileForm.avatar = file.url;
  void saveProfile();
}

async function handleAvatarUpload(opts: UploadRequestOptions) {
  uploadingAvatar.value = true;
  try {
    const res = await uploadMultipart<{ url: string }>('/system/user/profile/avatar', opts.file);
    profileForm.avatar = res.url;
    await permissionStore.fetchPermissionInfo();
    ElMessage.success('头像已更新');
  } finally {
    uploadingAvatar.value = false;
  }
}

async function saveProfile() {
  const valid = await profileRef.value?.validate().catch(() => false);
  if (!valid) return;
  savingProfile.value = true;
  try {
    await unwrapApi(putAdminApiSystemUserProfile(profileForm));
    await permissionStore.fetchPermissionInfo();
    ElMessage.success('个人资料已更新');
  } finally {
    savingProfile.value = false;
  }
}

async function savePassword() {
  const valid = await pwdRef.value?.validate().catch(() => false);
  if (!valid) return;
  savingPwd.value = true;
  try {
    await unwrapApi(
      putAdminApiSystemUserProfilePassword({
        oldPassword: pwdForm.oldPassword,
        newPassword: pwdForm.newPassword,
      })
    );
    ElMessage.success('密码修改成功');
    pwdForm.oldPassword = '';
    pwdForm.newPassword = '';
    pwdForm.confirmPassword = '';
  } finally {
    savingPwd.value = false;
  }
}

onMounted(() => {
  void loadProfile();
});
</script>
