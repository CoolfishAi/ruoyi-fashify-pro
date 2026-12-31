import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { ElNotification } from 'element-plus';
import {
  getAdminApiSystemNotifyMyList,
  getAdminApiSystemNotifyUnreadCount,
  postAdminApiSystemNotifySseTicket,
  putAdminApiSystemNotifyMarkAllRead,
  putAdminApiSystemNotifyMarkRead,
  unwrapApi,
} from '@/api';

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
  let connectionSeq = 0;
  let activeConnectSeq: number | null = null;
  let retryAttempt = 0;

  const hasUnread = computed(() => unreadCount.value > 0);

  async function fetchMessages() {
    const [page, unread] = await Promise.all([
      unwrapApi(getAdminApiSystemNotifyMyList({ pageNo: 1, pageSize: 20 })),
      unwrapApi(getAdminApiSystemNotifyUnreadCount()),
    ]);
    messages.value = page.list;
    unreadCount.value = unread;
  }

  async function markRead(id: number) {
    await unwrapApi(putAdminApiSystemNotifyMarkRead({ id }));
    const target = messages.value.find((m) => m.id === id);
    if (target && !target.readStatus) {
      target.readStatus = true;
      unreadCount.value = Math.max(0, unreadCount.value - 1);
    }
  }

  async function markAllRead() {
    await unwrapApi(putAdminApiSystemNotifyMarkAllRead());
    messages.value.forEach((m) => {
      m.readStatus = true;
    });
    unreadCount.value = 0;
  }

  function scheduleReconnect(expectedSeq: number) {
    if (expectedSeq !== connectionSeq || !localStorage.getItem('accessToken')) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delay = Math.min(30_000, 2000 * 2 ** retryAttempt);
    retryAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (expectedSeq === connectionSeq) {
        void connectSse();
      }
    }, delay);
  }

  async function connectSse() {
    if (activeConnectSeq !== null || eventSource || !localStorage.getItem('accessToken')) return;
    const seq = ++connectionSeq;
    activeConnectSeq = seq;
    try {
      const { ticket } = await unwrapApi(postAdminApiSystemNotifySseTicket());
      if (seq !== connectionSeq || !localStorage.getItem('accessToken')) return;
      const base = import.meta.env.VITE_API_BASE_URL || '/admin-api';
      const es = new EventSource(`${base}/system/notify/sse?ticket=${encodeURIComponent(ticket)}`);
      eventSource = es;

      es.addEventListener('connected', () => {
        if (seq !== connectionSeq) return;
        connected.value = true;
        retryAttempt = 0;
      });

      es.addEventListener('notify', (evt) => {
        if (seq !== connectionSeq) return;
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
        if (eventSource === es) eventSource = null;
        scheduleReconnect(seq);
      };
    } catch {
      if (seq !== connectionSeq) return;
      connected.value = false;
      scheduleReconnect(seq);
    } finally {
      if (activeConnectSeq === seq) {
        activeConnectSeq = null;
      }
    }
  }

  function disconnectSse() {
    connectionSeq += 1;
    activeConnectSeq = null;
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
