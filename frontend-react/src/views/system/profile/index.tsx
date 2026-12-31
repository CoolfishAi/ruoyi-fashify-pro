import { useCallback, useEffect, useState, type FC } from 'react';
import { FolderOpenOutlined, UploadOutlined } from '@ant-design/icons';
import {
  Avatar,
  Button,
  Card,
  Col,
  Form,
  Input,
  Row,
  Tabs,
  Tag,
  Upload,
  type UploadProps,
} from 'antd';
import {
  getAdminApiSystemUserProfile,
  putAdminApiSystemUserProfile,
  putAdminApiSystemUserProfilePassword,
  unwrapApi,
} from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { FileSpaceDialog, type FileSpaceItem } from '@/components/FileSpaceDialog';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { uploadMultipart } from '@/utils/request';

interface ProfileMeta {
  username: string;
  nickname: string;
  deptName: string;
  mobile: string;
  email: string;
  avatar: string;
  roles: string[];
}

interface ProfileFormValues {
  nickname: string;
  mobile?: string;
  email?: string;
}

interface PasswordFormValues {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const INITIAL_META: ProfileMeta = {
  username: '',
  nickname: '',
  deptName: '',
  mobile: '',
  email: '',
  avatar: '',
  roles: [],
};

export const ProfilePage: FC = () => {
  const fetchPermissionInfo = usePermissionStore((state) => state.fetchPermissionInfo);
  const [profileForm] = Form.useForm<ProfileFormValues>();
  const [pwdForm] = Form.useForm<PasswordFormValues>();

  const [meta, setMeta] = useState<ProfileMeta>(INITIAL_META);
  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [fileSpaceOpen, setFileSpaceOpen] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const data = await unwrapApi(getAdminApiSystemUserProfile());
      setMeta({
        username: data.username,
        nickname: data.nickname,
        deptName: data.deptName,
        mobile: data.mobile,
        email: data.email,
        avatar: data.avatar,
        roles: data.roles,
      });
      profileForm.setFieldsValue({
        nickname: data.nickname,
        mobile: data.mobile,
        email: data.email,
      });
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setLoading(false);
    }
  }, [profileForm]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const persistProfile = async (values: ProfileFormValues, nextAvatar: string) => {
    setSavingProfile(true);
    try {
      await unwrapApi(
        putAdminApiSystemUserProfile({
          nickname: values.nickname.trim(),
          mobile: values.mobile?.trim() || '',
          email: values.email?.trim() || '',
          avatar: nextAvatar,
        })
      );
      setMeta((prev) => ({
        ...prev,
        nickname: values.nickname.trim(),
        mobile: values.mobile?.trim() || '',
        email: values.email?.trim() || '',
        avatar: nextAvatar,
      }));
      await fetchPermissionInfo();
      getFeedback().message.success('个人资料已更新');
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload: UploadProps['customRequest'] = async (options) => {
    const rawFile = options.file;
    if (!(rawFile instanceof File)) {
      options.onError?.(new Error('无效的文件对象'));
      return;
    }
    setUploadingAvatar(true);
    try {
      const res = await uploadMultipart<{ url: string }>('/system/user/profile/avatar', rawFile);
      setMeta((prev) => ({ ...prev, avatar: res.url }));
      await fetchPermissionInfo();
      getFeedback().message.success('头像已更新');
      options.onSuccess?.(res);
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error('头像上传失败'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleAvatarSelect = (item: FileSpaceItem) => {
    const values = profileForm.getFieldsValue();
    const nickname = values.nickname || meta.nickname || meta.username;
    void persistProfile(
      {
        nickname,
        mobile: values.mobile ?? meta.mobile,
        email: values.email ?? meta.email,
      },
      item.url
    );
  };

  const handleSavePassword = async (values: PasswordFormValues) => {
    setSavingPwd(true);
    try {
      await unwrapApi(
        putAdminApiSystemUserProfilePassword({
          oldPassword: values.oldPassword,
          newPassword: values.newPassword,
        })
      );
      getFeedback().message.success('密码修改成功');
      pwdForm.resetFields();
    } catch {
      // Request interceptor surfaces error notification.
    } finally {
      setSavingPwd(false);
    }
  };

  const avatarInitial = (meta.nickname || meta.username || 'U').slice(0, 1).toUpperCase();

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={8}>
        <Card variant="borderless" className="shadow-sm" loading={loading}>
          <div className="flex flex-col items-center text-center py-2">
            <Avatar
              size={88}
              src={meta.avatar || undefined}
              className="mb-3"
              style={{ backgroundColor: 'var(--ant-color-primary, #1677ff)' }}
            >
              {avatarInitial}
            </Avatar>
            <div className="text-lg font-semibold text-slate-800 dark:text-slate-100">
              {meta.nickname || meta.username || '用户'}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              @{meta.username || '-'} · {meta.deptName || '未分配部门'}
            </div>
            <div className="flex flex-wrap gap-1.5 justify-center mt-3">
              {meta.roles.map((role) => (
                <Tag key={role} color="processing">
                  {role}
                </Tag>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
              <Upload
                showUploadList={false}
                accept="image/png,image/jpeg,image/webp,image/gif"
                customRequest={handleAvatarUpload}
              >
                <Button type="primary" size="small" icon={<UploadOutlined />} loading={uploadingAvatar}>
                  上传头像
                </Button>
              </Upload>
              <AuthGuard perm="infra:file:query">
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => setFileSpaceOpen(true)}
                >
                  从文件空间更换头像
                </Button>
              </AuthGuard>
            </div>
          </div>
        </Card>
      </Col>

      <Col xs={24} lg={16}>
        <Card variant="borderless" className="shadow-sm">
          <Tabs
            defaultActiveKey="basic"
            items={[
              {
                key: 'basic',
                label: '基本资料',
                forceRender: true,
                children: (
                  <Form<ProfileFormValues>
                    form={profileForm}
                    layout="horizontal"
                    labelCol={{ span: 5 }}
                    wrapperCol={{ span: 16 }}
                    className="max-w-lg mt-2"
                    onFinish={(vals) => void persistProfile(vals, meta.avatar)}
                  >
                    <Form.Item
                      label="昵称"
                      name="nickname"
                      rules={[{ required: true, whitespace: true, message: '请输入昵称' }]}
                    >
                      <Input placeholder="请输入昵称" />
                    </Form.Item>
                    <Form.Item label="手机号" name="mobile">
                      <Input placeholder="请输入手机号" />
                    </Form.Item>
                    <Form.Item label="邮箱" name="email">
                      <Input placeholder="请输入邮箱" />
                    </Form.Item>
                    <Form.Item wrapperCol={{ offset: 5, span: 16 }}>
                      <Button type="primary" htmlType="submit" loading={savingProfile}>
                        保存资料
                      </Button>
                    </Form.Item>
                  </Form>
                ),
              },
              {
                key: 'password',
                label: '修改密码',
                children: (
                  <Form<PasswordFormValues>
                    form={pwdForm}
                    layout="horizontal"
                    labelCol={{ span: 5 }}
                    wrapperCol={{ span: 16 }}
                    className="max-w-lg mt-2"
                    onFinish={(vals) => void handleSavePassword(vals)}
                  >
                    <Form.Item
                      label="原密码"
                      name="oldPassword"
                      rules={[{ required: true, message: '请输入原密码' }]}
                    >
                      <Input.Password placeholder="请输入原密码" autoComplete="current-password" />
                    </Form.Item>
                    <Form.Item
                      label="新密码"
                      name="newPassword"
                      rules={[
                        { required: true, message: '请输入新密码' },
                        { min: 6, message: '新密码至少 6 位' },
                      ]}
                    >
                      <Input.Password placeholder="请输入至少 6 位新密码" autoComplete="new-password" />
                    </Form.Item>
                    <Form.Item
                      label="确认密码"
                      name="confirmPassword"
                      dependencies={['newPassword']}
                      rules={[
                        { required: true, message: '请再次输入新密码' },
                        ({ getFieldValue }) => ({
                          validator(_, value) {
                            if (!value || getFieldValue('newPassword') === value) {
                              return Promise.resolve();
                            }
                            return Promise.reject(new Error('两次输入密码不一致'));
                          },
                        }),
                      ]}
                    >
                      <Input.Password placeholder="请再次输入新密码" autoComplete="new-password" />
                    </Form.Item>
                    <Form.Item wrapperCol={{ offset: 5, span: 16 }}>
                      <Button type="primary" htmlType="submit" loading={savingPwd}>
                        更新密码
                      </Button>
                    </Form.Item>
                  </Form>
                ),
              },
            ]}
          />
        </Card>
      </Col>

      <FileSpaceDialog
        open={fileSpaceOpen}
        defaultFolder="avatar"
        onClose={() => setFileSpaceOpen(false)}
        onSelect={handleAvatarSelect}
      />
    </Row>
  );
};

export default ProfilePage;
