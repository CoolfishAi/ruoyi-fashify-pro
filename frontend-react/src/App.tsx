import { useEffect, type FC } from 'react';
import { App as AntdApp, ConfigProvider, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { useNavigate } from 'react-router-dom';
import { AppRoutes } from '@/router';
import { registerNavigator } from '@/router/navigation';
import { useAppStore } from '@/store/app';
import { registerFeedback } from '@/utils/feedback';

dayjs.locale('zh-cn');

const FeedbackBridge: FC = () => {
  const appApi = AntdApp.useApp();
  useEffect(() => {
    registerFeedback(appApi);
  }, [appApi]);
  return null;
};

const NavigatorBridge: FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    registerNavigator(navigate);
  }, [navigate]);
  return null;
};

export const App: FC = () => {
  const dark = useAppStore((state) => state.dark);
  const primaryColor = useAppStore((state) => state.primaryColor);
  const size = useAppStore((state) => state.size);

  return (
    <ConfigProvider
      locale={zhCN}
      componentSize={size}
      theme={{
        cssVar: { key: 'ruoyi-react' },
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: primaryColor,
          borderRadius: 6,
        },
      }}
    >
      <AntdApp>
        <FeedbackBridge />
        <NavigatorBridge />
        <AppRoutes />
      </AntdApp>
    </ConfigProvider>
  );
};

export default App;
