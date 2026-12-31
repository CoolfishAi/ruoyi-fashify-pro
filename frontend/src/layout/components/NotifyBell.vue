<template>
  <el-popover placement="bottom-end" :width="340" trigger="click" @show="notifyStore.fetchMessages">
    <template #reference>
      <el-badge :value="notifyStore.unreadCount" :hidden="notifyStore.unreadCount === 0" class="cursor-pointer">
        <el-button circle text aria-label="站内通知">
          <el-icon :size="18"><Bell /></el-icon>
        </el-button>
      </el-badge>
    </template>

    <div class="flex items-center justify-between mb-2">
      <div class="flex items-center gap-2">
        <span class="font-semibold text-sm">站内消息</span>
        <span
          class="inline-block w-2 h-2 rounded-full"
          :class="notifyStore.connected ? 'bg-emerald-500' : 'bg-slate-300'"
          :title="notifyStore.connected ? '实时推送已连接' : '实时推送未连接'"
        />
      </div>
      <el-button type="primary" link size="small" :disabled="notifyStore.unreadCount === 0" @click="notifyStore.markAllRead">
        全部已读
      </el-button>
    </div>

    <div v-if="notifyStore.messages.length === 0" class="text-center text-slate-400 text-xs py-6">
      暂无通知消息
    </div>
    <div v-else class="max-h-72 overflow-y-auto divide-y dark:divide-slate-800">
      <div
        v-for="msg in notifyStore.messages"
        :key="msg.id"
        class="py-2.5 px-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 rounded transition-colors"
        :class="msg.readStatus ? 'opacity-65' : ''"
        @click="notifyStore.markRead(msg.id)"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-medium truncate">{{ msg.title }}</span>
          <el-tag v-if="!msg.readStatus" size="small" type="danger" effect="plain">未读</el-tag>
        </div>
        <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{{ msg.content }}</div>
        <div class="text-[11px] text-slate-400 mt-1">{{ formatTime(msg.createTime) }}</div>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useNotifyStore } from '@/store/modules/notify';

const notifyStore = useNotifyStore();

function formatTime(iso: string) {
  if (!iso) return '';
  return iso.replace('T', ' ').slice(0, 19);
}

onMounted(() => {
  void notifyStore.fetchMessages();
  void notifyStore.connectSse();
});

onBeforeUnmount(() => {
  notifyStore.disconnectSse();
});
</script>
