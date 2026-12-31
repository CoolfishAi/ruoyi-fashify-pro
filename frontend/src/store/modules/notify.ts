import { defineStore } from 'pinia';

export interface NotifyMessage {
  id: number | string;
  title: string;
  content: string;
  readStatus: boolean;
  createTime: string;
}

export const useNotifyStore = defineStore('notify', {
  state: () => ({
    messages: [] as NotifyMessage[],
  }),
  getters: {
    unreadCount: (state) => state.messages.filter((m) => !m.readStatus).length,
  },
  actions: {
    pushMessage(msg: NotifyMessage) {
      this.messages.unshift(msg);
    },
    markAllRead() {
      this.messages.forEach((m) => {
        m.readStatus = true;
      });
    },
  },
});
