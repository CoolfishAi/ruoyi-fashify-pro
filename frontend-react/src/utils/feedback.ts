import type { MessageInstance, MessageType } from 'antd/es/message/interface';
import type { HookAPI, ModalFuncWithPromise } from 'antd/es/modal/useModal';
import type { NotificationInstance } from 'antd/es/notification/interface';

export interface FeedbackApi {
  message: MessageInstance;
  notification: NotificationInstance;
  modal: HookAPI;
}

const noop = () => undefined;

const noopMessageType: MessageType = Object.assign(() => undefined, {
  then<TResult1 = boolean, TResult2 = never>(
    onfulfilled?: ((value: boolean) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(true).then(onfulfilled, onrejected);
  },
});

const noopModalFunc: ModalFuncWithPromise = () => ({
  destroy: noop,
  update: noop,
  then: (resolve) => Promise.resolve(resolve(false)),
});

const fallbackFeedback: FeedbackApi = {
  message: {
    info: () => noopMessageType,
    success: () => noopMessageType,
    error: () => noopMessageType,
    warning: () => noopMessageType,
    loading: () => noopMessageType,
    open: () => noopMessageType,
    destroy: noop,
  },
  notification: {
    info: noop,
    success: noop,
    error: noop,
    warning: noop,
    open: noop,
    destroy: noop,
  },
  modal: {
    info: noopModalFunc,
    success: noopModalFunc,
    error: noopModalFunc,
    warning: noopModalFunc,
    confirm: noopModalFunc,
  },
};

let feedbackInstance: FeedbackApi | null = null;
const recentToastTimestamps = new Map<string, number>();

export function registerFeedback(api: FeedbackApi): void {
  feedbackInstance = api;
}

export function getFeedback(): FeedbackApi {
  return feedbackInstance ?? fallbackFeedback;
}

export function showErrorToast(msg: string): void {
  const now = Date.now();
  const prev = recentToastTimestamps.get(msg);
  if (prev !== undefined && now - prev < 1500) return;
  recentToastTimestamps.set(msg, now);
  getFeedback().message.error(msg);
}

export function resetToastDedup(): void {
  recentToastTimestamps.clear();
}
