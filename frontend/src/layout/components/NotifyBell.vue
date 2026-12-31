<template>
  <el-popover placement="bottom-end" :width="320" trigger="click">
    <template #reference>
      <el-badge :value="notifyStore.unreadCount" :hidden="notifyStore.unreadCount === 0" class="cursor-pointer">
        <el-button circle size="small" title="站内信">🔔</el-button>
      </el-badge>
    </template>
    <div class="flex items-center justify-between mb-2">
      <span class="font-medium text-slate-700">站内消息</span>
      <el-button link type="primary" size="small" @click="notifyStore.markAllRead">全部已读</el-button>
    </div>
    <div v-if="notifyStore.messages.length === 0" class="text-center text-slate-400 py-6 text-sm">
      暂无新消息
    </div>
    <div v-else class="max-h-64 overflow-auto space-y-2">
      <div
        v-for="msg in notifyStore.messages"
        :key="msg.id"
        class="p-2 rounded border text-xs"
        :class="msg.readStatus ? 'bg-slate-50 text-slate-400' : 'bg-blue-50 border-blue-200 text-slate-700'"
      >
        <div class="font-medium">{{ msg.title }}</div>
        <div class="mt-1">{{ msg.content }}</div>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { useNotifyStore } from '@/store/modules/notify';

const notifyStore = useNotifyStore();
</script>
