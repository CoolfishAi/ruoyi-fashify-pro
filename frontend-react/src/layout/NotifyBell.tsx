import { useEffect, useState, type FC } from 'react';
import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Empty, Popover, Tag } from 'antd';
import { useNotifyStore } from '@/store/notify';
import { formatDateTime } from '@/utils/format';

export const NotifyBell: FC = () => {
  const [open, setOpen] = useState(false);
  const messages = useNotifyStore((state) => state.messages);
  const unreadCount = useNotifyStore((state) => state.unreadCount);
  const connected = useNotifyStore((state) => state.connected);
  const fetchMessages = useNotifyStore((state) => state.fetchMessages);
  const markRead = useNotifyStore((state) => state.markRead);
  const markAllRead = useNotifyStore((state) => state.markAllRead);
  const connectSse = useNotifyStore((state) => state.connectSse);
  const disconnectSse = useNotifyStore((state) => state.disconnectSse);

  useEffect(() => {
    void fetchMessages().catch(() => {
      // Request interceptor surfaces errors when appropriate.
    });
    void connectSse();
    return () => {
      disconnectSse();
    };
  }, [fetchMessages, connectSse, disconnectSse]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchMessages().catch(() => {
        // Ignore transient popover refresh errors.
      });
    }
  };

  const content = (
    <div style={{ width: 316 }}>
      <div className="flex items-center justify-between pb-2 mb-2 border-0 border-b border-solid border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sm">站内消息</span>
          <span
            className={`inline-block w-2 h-2 rounded-full ${
              connected ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
            }`}
            title={connected ? '实时推送已连接' : '实时推送未连接'}
          />
          <span className="text-[11px] text-slate-400">
            {connected ? '实时推送已连接' : '实时推送未连接'}
          </span>
        </div>
        <Button
          type="link"
          size="small"
          disabled={unreadCount === 0}
          onClick={() => void markAllRead().catch(() => {})}
          style={{ paddingInline: 0 }}
        >
          全部已读
        </Button>
      </div>

      {messages.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知消息" className="my-4" />
      ) : (
        <div className="max-h-72 overflow-y-auto flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
          {messages.map((msg) => (
            <button
              key={msg.id}
              type="button"
              onClick={() => void markRead(msg.id).catch(() => {})}
              className={`w-full text-left py-2.5 px-2 bg-transparent border-0 rounded cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 ${
                msg.readStatus ? 'opacity-65' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium truncate text-slate-800 dark:text-slate-100">
                  {msg.title}
                </span>
                {!msg.readStatus ? (
                  <Tag color="error" variant="outlined" className="m-0 shrink-0">
                    未读
                  </Tag>
                ) : null}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                {msg.content}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {formatDateTime(msg.createTime)}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      trigger="click"
      placement="bottomRight"
      content={content}
    >
      <span className="inline-flex items-center cursor-pointer">
        <Badge count={unreadCount} size="small" offset={[-4, 4]}>
          <Button type="text" shape="circle" aria-label="站内通知" icon={<BellOutlined />} />
        </Badge>
      </span>
    </Popover>
  );
};
