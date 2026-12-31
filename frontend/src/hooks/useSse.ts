import { onBeforeUnmount, ref } from 'vue';
import { useNotifyStore } from '@/store/modules/notify';

export function useSse(url = '/admin-api/system/notify/sse') {
  const connected = ref(false);
  let es: EventSource | null = null;

  function connect() {
    const token = localStorage.getItem('accessToken');
    if (!token || es) return;
    const notifyStore = useNotifyStore();
    es = new EventSource(url + '?token=' + encodeURIComponent(token));
    es.onopen = () => {
      connected.value = true;
    };
    es.addEventListener('notify', (evt: MessageEvent) => {
      try {
        const data = JSON.parse(evt.data);
        notifyStore.pushMessage({
          id: data.id ?? Date.now(),
          title: data.title ?? '系统通知',
          content: data.content ?? '',
          readStatus: false,
          createTime: data.createTime ?? new Date().toLocaleTimeString(),
        });
      } catch {
        // ignore malformed payload
      }
    });
    es.onerror = () => {
      connected.value = false;
    };
  }

  function disconnect() {
    es?.close();
    es = null;
    connected.value = false;
  }

  onBeforeUnmount(disconnect);
  return { connected, connect, disconnect };
}
