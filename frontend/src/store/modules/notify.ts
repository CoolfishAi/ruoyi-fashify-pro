import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { ElNotification } from 'element-plus';
import http, { type PageData } from '@/utils/request';

export interface NotifyMessage {
  id: number;
  userId: number;
  title: string;
  content: string;
  readStatus: boolean;
  readTime: string;
  createTime: string;
}

export const useNotifyStore = defineStore('notify', () => {
  const messages = ref<NotifyMessage[]>([]);
  const unreadCount = ref(0);
  const connected = ref(false);

  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;

  const hasUnread = computed(() => unreadCount.value > 0);

  async function fetchMessages() {
    const [page, unread] = await Promise.all([
      http.get<PageData<NotifyMessage>>('/system/notify/my-list', { pageNo: 1, pageSize: 20 }),
      http.get<number>('/system/notify/unread-count'),
    ]);
    messages.value = page.list;
    unreadCount.value = unread;
  }

  async function markRead(id: number) {
    await http.put('/system/notify/mark-read', { id });
    const target = messages.value.find((m) => m.id === id);
    if (target && !target.readStatus) {
      target.readStatus = true;
      unreadCount.value = Math.max(0, unreadCount.value - 1);
    }
  }

  async function markAllRead() {
    await http.put('/system/notify/mark-all-read', {});
    messages.value.forEach((m) => {
      m.readStatus = true;
    });
    unreadCount.value = 0;
  }

  async function connectSse() {
    if (eventSource || !localStorage.getItem('accessToken')) return;
    try {
      const { ticket } = await http.post<{ ticket: string }>('/system/notify/sse-ticket', {});
      const base = import.meta.env.VITE_API_BASE_URL || '/admin-api';
      const es = new EventSource(`${base}/system/notify/sse?ticket=${encodeURIComponent(ticket)}`);
      eventSource = es;

      es.addEventListener('connected', () => {
        connected.value = true;
        retryAttempt = 0;
      });

      es.addEventListener('notify', (evt) => {
        try {
          const msg = JSON.parse((evt as MessageEvent).data) as NotifyMessage;
          messages.value = [msg, ...messages.value].slice(0, 30);
          unreadCount.value += 1;
          ElNotification({ title: msg.title, message: msg.content, type: 'info' });
        } catch {
          // ignore malformed SSE event
        }
      });

      es.onerror = () => {
        connected.value = false;
        es.close();
        eventSource = null;
        if (!localStorage.getItem('accessToken')) return;
        const delay = Math.min(30_000, 2000 * 2 ** retryAttempt);
        retryAttempt += 1;
        reconnectTimer = setTimeout(() => {
          void connectSse();
        }, delay);
      };
    } catch {
      connected.value = false;
    }
  }

  function disconnectSse() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    connected.value = false;
    retryAttempt = 0;
  }

  function reset() {
    disconnectSse();
    messages.value = [];
    unreadCount.value = 0;
  }

  return {
    messages,
    unreadCount,
    hasUnread,
    connected,
    fetchMessages,
    markRead,
    markAllRead,
    connectSse,
    disconnectSse,
    reset,
  };
});
