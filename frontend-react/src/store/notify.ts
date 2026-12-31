import { create } from 'zustand';
import {
  getAdminApiSystemNotifyMyList,
  getAdminApiSystemNotifyUnreadCount,
  postAdminApiSystemNotifySseTicket,
  putAdminApiSystemNotifyMarkAllRead,
  putAdminApiSystemNotifyMarkRead,
  unwrapApi,
} from '@/api';
import { getFeedback } from '@/utils/feedback';

export interface NotifyMessage {
  id: number;
  userId: number;
  title: string;
  content: string;
  readStatus: boolean;
  readTime: string;
  createTime: string;
}

export interface NotifyState {
  messages: NotifyMessage[];
  unreadCount: number;
  connected: boolean;
  fetchMessages: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  connectSse: () => Promise<void>;
  disconnectSse: () => void;
  reset: () => void;
}

let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let connectionSeq = 0;
let activeConnectSeq: number | null = null;
let retryAttempt = 0;

function scheduleReconnect(expectedSeq: number) {
  if (expectedSeq !== connectionSeq || !localStorage.getItem('accessToken')) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const delay = Math.min(30_000, 2000 * 2 ** retryAttempt);
  retryAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (expectedSeq === connectionSeq) {
      void useNotifyStore.getState().connectSse();
    }
  }, delay);
}

export const useNotifyStore = create<NotifyState>((set, get) => ({
  messages: [],
  unreadCount: 0,
  connected: false,

  fetchMessages: async () => {
    const [page, unread] = await Promise.all([
      unwrapApi(getAdminApiSystemNotifyMyList({ pageNo: 1, pageSize: 20 })),
      unwrapApi(getAdminApiSystemNotifyUnreadCount()),
    ]);
    set({ messages: page.list, unreadCount: unread });
  },

  markRead: async (id) => {
    await unwrapApi(putAdminApiSystemNotifyMarkRead({ id }));
    set((state) => {
      const target = state.messages.find((m) => m.id === id);
      if (!target || target.readStatus) return state;
      return {
        messages: state.messages.map((m) => (m.id === id ? { ...m, readStatus: true } : m)),
        unreadCount: Math.max(0, state.unreadCount - 1),
      };
    });
  },

  markAllRead: async () => {
    await unwrapApi(putAdminApiSystemNotifyMarkAllRead());
    set((state) => ({
      messages: state.messages.map((m) => ({ ...m, readStatus: true })),
      unreadCount: 0,
    }));
  },

  connectSse: async () => {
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
        retryAttempt = 0;
        set({ connected: true });
      });

      es.addEventListener('notify', (evt) => {
        if (seq !== connectionSeq) return;
        try {
          const msg = JSON.parse((evt as MessageEvent).data) as NotifyMessage;
          set((state) => ({
            messages: [msg, ...state.messages].slice(0, 30),
            unreadCount: state.unreadCount + 1,
          }));
          getFeedback().notification.info({ title: msg.title, description: msg.content });
        } catch {
          // ignore malformed SSE event
        }
      });

      es.onerror = () => {
        if (seq !== connectionSeq) return;
        set({ connected: false });
        es.close();
        if (eventSource === es) eventSource = null;
        scheduleReconnect(seq);
      };
    } catch {
      if (seq !== connectionSeq) return;
      set({ connected: false });
      scheduleReconnect(seq);
    } finally {
      if (activeConnectSeq === seq) {
        activeConnectSeq = null;
      }
    }
  },

  disconnectSse: () => {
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
    retryAttempt = 0;
    set({ connected: false });
  },

  reset: () => {
    get().disconnectSse();
    set({ messages: [], unreadCount: 0 });
  },
}));
