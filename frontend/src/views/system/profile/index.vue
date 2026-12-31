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

        <el-tab-pane label="双因素认证 (2FA)" name="security">
          <div class="space-y-6 mt-2">
            <div class="rounded-lg border border-slate-200 dark:border-slate-700 p-4">
              <div class="flex items-center justify-between mb-2">
                <div>
                  <div class="font-medium text-slate-800 dark:text-slate-100">双因素认证 (TOTP 2FA)</div>
                  <div class="text-xs text-slate-500 mt-0.5">
                    支持 Google Authenticator / 1Password / Microsoft Authenticator 动态 6 位验证码
                  </div>
                </div>
                <el-tag :type="profileInfo.totpEnabled ? 'success' : 'info'">
                  {{ profileInfo.totpEnabled ? '已开启' : '未开启' }}
                </el-tag>
              </div>

              <div v-if="!profileInfo.totpEnabled" class="mt-3">
                <el-button v-if="!totpSetupData.secret" type="primary" size="small" :loading="totpLoading" @click="startTotpSetup">
                  开启双因素认证
                </el-button>
                <div v-else class="space-y-3 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg">
                  <div class="text-xs text-slate-600 dark:text-slate-300">
                    1. 在身份验证器中手动输入密钥或导入以下 OTPAuth URI:
                  </div>
                  <div class="flex items-center gap-2">
                    <el-input :model-value="totpSetupData.secret" readonly size="small" />
                    <el-button size="small" @click="copyText(totpSetupData.secret)">复制密钥</el-button>
                  </div>
                  <div class="flex items-center gap-2">
                    <el-input :model-value="totpSetupData.otpauthUrl" readonly size="small" />
                    <el-button size="small" @click="copyText(totpSetupData.otpauthUrl)">复制 URI</el-button>
                  </div>
                  <div class="text-xs text-slate-600 dark:text-slate-300">
                    2. 输入验证器生成的 6 位数字验证码完成绑定:
                  </div>
                  <div class="flex items-center gap-2 max-w-xs">
                    <el-input v-model="totpEnableCode" maxlength="6" placeholder="6 位动态验证码" size="small" />
                    <el-button type="primary" size="small" :loading="totpLoading" @click="confirmTotpEnable">确认开启</el-button>
                    <el-button size="small" @click="totpSetupData.secret = ''">取消</el-button>
                  </div>
                </div>
              </div>

              <div v-else class="mt-3">
                <div class="flex flex-wrap items-center gap-2 max-w-xl">
                  <el-input v-model="totpDisableForm.password" type="password" show-password placeholder="输入当前登录密码" size="small" style="width: 190px" />
                  <el-input v-model="totpDisableForm.code" maxlength="6" placeholder="6 位动态验证码" size="small" style="width: 150px" />
                  <el-button type="danger" size="small" :loading="totpLoading" @click="confirmTotpDisable">关闭双因素认证</el-button>
                </div>
              </div>
            </div>
          </div>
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
  postAdminApiSystemUserProfileTotpDisable,
  postAdminApiSystemUserProfileTotpEnable,
  postAdminApiSystemUserProfileTotpSetup,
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
const totpLoading = ref(false);
const profileRef = ref<FormInstance>();
const pwdRef = ref<FormInstance>();

const profileInfo = reactive({ username: '', deptName: '', totpEnabled: false, roles: [] as string[] });
const profileForm = reactive({ nickname: '', mobile: '', email: '', avatar: '' });
const pwdForm = reactive({ oldPassword: '', newPassword: '', confirmPassword: '' });
const totpSetupData = reactive({ secret: '', otpauthUrl: '' });
const totpEnableCode = ref('');
const totpDisableForm = reactive({ password: '', code: '' });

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
  profileInfo.totpEnabled = data.totpEnabled;
  profileInfo.roles = data.roles;
  profileForm.nickname = data.nickname;
  profileForm.mobile = data.mobile;
  profileForm.email = data.email;
  profileForm.avatar = data.avatar;
}

async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
  ElMessage.success('已复制到剪贴板');
}

async function startTotpSetup() {
  totpLoading.value = true;
  try {
    const data = await unwrapApi(postAdminApiSystemUserProfileTotpSetup());
    totpSetupData.secret = data.secret;
    totpSetupData.otpauthUrl = data.otpauthUrl;
    totpEnableCode.value = '';
  } finally {
    totpLoading.value = false;
  }
}

async function confirmTotpEnable() {
  if (!/^\d{6}$/.test(totpEnableCode.value.trim())) {
    ElMessage.warning('请输入 6 位数字验证码');
    return;
  }
  totpLoading.value = true;
  try {
    await unwrapApi(postAdminApiSystemUserProfileTotpEnable({ code: totpEnableCode.value.trim() }));
    ElMessage.success('双因素认证已开启');
    totpSetupData.secret = '';
    totpSetupData.otpauthUrl = '';
    totpEnableCode.value = '';
    await loadProfile();
  } finally {
    totpLoading.value = false;
  }
}

async function confirmTotpDisable() {
  if (!totpDisableForm.password || !/^\d{6}$/.test(totpDisableForm.code.trim())) {
    ElMessage.warning('请输入登录密码和 6 位数字验证码');
    return;
  }
  totpLoading.value = true;
  try {
    await unwrapApi(
      postAdminApiSystemUserProfileTotpDisable({
        password: totpDisableForm.password,
        code: totpDisableForm.code.trim(),
      })
    );
    ElMessage.success('双因素认证已关闭');
    totpDisableForm.password = '';
    totpDisableForm.code = '';
    await loadProfile();
  } finally {
    totpLoading.value = false;
  }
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
