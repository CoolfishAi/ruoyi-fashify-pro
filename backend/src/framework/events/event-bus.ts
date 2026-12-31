import { EventEmitter } from 'node:events';

export interface NotifyPushEvent {
  tenantId: number;
  userId: number;
  message: {
    id: number;
    title: string;
    content: string;
    readStatus: boolean;
    createTime: string;
  };
}

interface AppEventMap {
  'notify:push': [NotifyPushEvent];
  'dict:changed': [{ dictType: string }];
  'perm:changed': [{ tenantId: number; userId?: number }];
}

class TypedEventBus {
  private readonly emitter = new EventEmitter();

  emit<K extends keyof AppEventMap>(event: K, ...args: AppEventMap[K]) {
    this.emitter.emit(event, ...args);
  }

  on<K extends keyof AppEventMap>(event: K, listener: (...args: AppEventMap[K]) => void) {
    this.emitter.on(event, listener);
  }

  off<K extends keyof AppEventMap>(event: K, listener: (...args: AppEventMap[K]) => void) {
    this.emitter.off(event, listener);
  }
}

export const eventBus = new TypedEventBus();
