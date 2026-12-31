import { useCallback, useEffect, useState, type FC } from 'react';
import { KeyOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Checkbox, Form, Input, Select } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BizApiError,
  getAdminApiSystemAuthCaptcha,
  getAdminApiSystemTenantGetIdByDomain,
  getAdminApiSystemTenantSimpleList,
  postAdminApiSystemAuthLogin,
  unwrapApi,
} from '@/api';
import { resolveSafeRedirect } from '@/router/navigation';
import { useAuthStore } from '@/store/auth';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';

interface TenantOption {
  id: number;
  name: string;
}

interface CaptchaState {
  enabled: boolean;
  captchaId: string;
  svg: string;
}

interface LoginFormValues {
  tenantId: string;
  username: string;
  password: string;
  captchaCode?: string;
  totpCode?: string;
  rememberMe: boolean;
}

const isDev = import.meta.env.DEV;

export const LoginPage: FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const setTenantId = useAuthStore((state) => state.setTenantId);
  const setTokens = useAuthStore((state) => state.setTokens);
  const setAuthenticating = useAuthStore((state) => state.setAuthenticating);
  const clearLocalState = useAuthStore((state) => state.clearLocalState);
  const fetchPermissionInfo = usePermissionStore((state) => state.fetchPermissionInfo);
  const resetPermission = usePermissionStore((state) => state.reset);

  const [form] = Form.useForm<LoginFormValues>();
  const [loading, setLoading] = useState(false);
  const [totpRequired, setTotpRequired] = useState(false);
  const [tenants, setTenants] = useState<TenantOption[]>([{ id: 1, name: '默认租户' }]);
  const [captcha, setCaptcha] = useState<CaptchaState>({ enabled: false, captchaId: '', svg: '' });

  const loadTenants = useCallback(async () => {
    try {
      const list = await unwrapApi(getAdminApiSystemTenantSimpleList());
      if (list.length > 0) {
        setTenants(list);
      }
    } catch {
      // Fallback to default tenant #1.
    }
  }, []);

  const detectTenantByDomain = useCallback(async () => {
    if (localStorage.getItem('tenantId')) return;
    const host = window.location.hostname;
    if (!host || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return;
    try {
      const res = await unwrapApi(getAdminApiSystemTenantGetIdByDomain({ domain: host }));
      if (res.id) {
        form.setFieldValue('tenantId', String(res.id));
      }
    } catch {
      // domain not mapped to a specific tenant
    }
  }, [form]);

  const loadCaptcha = useCallback(async () => {
    try {
      const data = await unwrapApi(getAdminApiSystemAuthCaptcha());
      setCaptcha({ enabled: data.enabled, captchaId: data.captchaId, svg: data.svg });
      form.setFieldValue('captchaCode', '');
    } catch {
      setCaptcha({ enabled: false, captchaId: '', svg: '' });
    }
  }, [form]);

  useEffect(() => {
    void loadTenants();
    void detectTenantByDomain();
    void loadCaptcha();
  }, [loadTenants, detectTenantByDomain, loadCaptcha]);

  const fillDevAccount = () => {
    setTotpRequired(false);
    form.setFieldsValue({
      tenantId: '1',
      username: 'admin',
      password: 'admin123',
      totpCode: '',
    });
  };

  const handleValuesChange = (changed: Partial<LoginFormValues>) => {
    if (totpRequired && ('tenantId' in changed || 'username' in changed)) {
      setTotpRequired(false);
      form.setFieldValue('totpCode', '');
    }
  };

  const handleSubmit = async (values: LoginFormValues) => {
    setLoading(true);
    let tokensApplied = false;
    try {
      const res = await unwrapApi(
        postAdminApiSystemAuthLogin(
          {
            username: values.username.trim(),
            password: values.password,
            ...(captcha.enabled
              ? { captchaId: captcha.captchaId, captchaCode: (values.captchaCode || '').trim() }
              : {}),
            ...(values.totpCode?.trim() ? { totpCode: values.totpCode.trim() } : {}),
          },
          { headers: { 'tenant-id': values.tenantId } }
        )
      );

      setTenantId(values.tenantId);
      setAuthenticating(true);
      setTokens(res);
      tokensApplied = true;

      if (values.rememberMe) {
        localStorage.setItem('remember.username', values.username.trim());
      } else {
        localStorage.removeItem('remember.username');
      }

      await fetchPermissionInfo();
      getFeedback().message.success('登录成功');

      navigate(resolveSafeRedirect(location.search), { replace: true });
    } catch (err) {
      if (tokensApplied) {
        clearLocalState();
        resetPermission();
      }
      if (err instanceof BizApiError && err.code === 1002000007) {
        setTotpRequired(true);
        getFeedback().message.info('该账号已开启双因素认证，请输入 6 位动态验证码');
      }
      if (captcha.enabled) {
        void loadCaptcha();
      }
    } finally {
      setAuthenticating(false);
      setLoading(false);
    }
  };

  const rememberedUsername =
    typeof localStorage !== 'undefined' ? localStorage.getItem('remember.username') || '' : '';
  const initialTenantId =
    typeof localStorage !== 'undefined' ? localStorage.getItem('tenantId') || '1' : '1';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-sky-50 via-white to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-solid border-slate-200/80 dark:border-slate-800 p-8">
        <div className="text-center mb-7">
          <div
            className="inline-flex items-center justify-center w-12 h-12 rounded-xl text-white font-bold text-xl mb-3 shadow-sm"
            style={{ backgroundColor: 'var(--ant-color-primary, #1677ff)' }}
          >
            R
          </div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100 m-0">
            RuoYi-Fastify-Pro
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 mb-0">
            多租户企业级全栈管理后台 · Ant Design Pro
          </p>
        </div>

        <Form<LoginFormValues>
          form={form}
          layout="vertical"
          size="large"
          requiredMark={false}
          initialValues={{
            tenantId: initialTenantId,
            username: rememberedUsername,
            password: '',
            captchaCode: '',
            totpCode: '',
            rememberMe: Boolean(rememberedUsername),
          }}
          onValuesChange={handleValuesChange}
          onFinish={(vals) => void handleSubmit(vals)}
        >
          <Form.Item
            label="选择租户"
            name="tenantId"
            rules={[{ required: true, message: '请选择租户' }]}
          >
            <Select
              placeholder="请选择租户"
              options={tenants.map((t) => ({
                label: `${t.name} (#${t.id})`,
                value: String(t.id),
              }))}
            />
          </Form.Item>

          <Form.Item
            label="用户名"
            name="username"
            rules={[{ required: true, whitespace: true, message: '请输入用户名' }]}
          >
            <Input
              prefix={<UserOutlined className="text-slate-400" />}
              placeholder="请输入用户名"
              autoComplete="username"
            />
          </Form.Item>

          <Form.Item
            label="密码"
            name="password"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password
              prefix={<LockOutlined className="text-slate-400" />}
              placeholder="请输入密码"
              autoComplete="current-password"
            />
          </Form.Item>

          {captcha.enabled ? (
            <Form.Item
              label="图形验证码"
              name="captchaCode"
              rules={[{ required: true, whitespace: true, message: '请输入验证码' }]}
            >
              <div className="flex items-center gap-2">
                <Input placeholder="输入计算结果" className="flex-1" />
                <button
                  type="button"
                  title="点击刷新验证码"
                  onClick={() => void loadCaptcha()}
                  className="shrink-0 h-[40px] p-0 bg-white rounded border border-solid border-slate-200 dark:border-slate-700 cursor-pointer overflow-hidden"
                  dangerouslySetInnerHTML={{ __html: captcha.svg }}
                />
              </div>
            </Form.Item>
          ) : null}

          {totpRequired ? (
            <Form.Item
              label="双因素验证码 (2FA)"
              name="totpCode"
              rules={[
                {
                  pattern: /^\d{6}$/,
                  message: '请输入 6 位动态验证码',
                },
                {
                  required: true,
                  message: '请输入 6 位动态验证码',
                },
              ]}
            >
              <Input
                prefix={<KeyOutlined className="text-slate-400" />}
                maxLength={6}
                placeholder="请输入 6 位动态验证码"
                autoComplete="one-time-code"
              />
            </Form.Item>
          ) : null}

          <div className="flex items-center justify-between mb-5">
            <Form.Item name="rememberMe" valuePropName="checked" noStyle>
              <Checkbox>记住用户名</Checkbox>
            </Form.Item>
            {isDev ? (
              <Button type="link" size="small" onClick={fillDevAccount} style={{ paddingInline: 0 }}>
                填入演示账号
              </Button>
            ) : null}
          </div>

          <Button type="primary" htmlType="submit" loading={loading} block size="large">
            登 录
          </Button>
        </Form>
      </div>
    </div>
  );
};

export default LoginPage;
