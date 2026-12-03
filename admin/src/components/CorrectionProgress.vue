<script setup lang="ts">
defineProps<{ done: number; total: number }>();
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <span class="text-muted whitespace-nowrap text-sm leading-none">{{ done }} / {{ total }} dikoreksi</span>
    <div class="h-1.5 overflow-hidden rounded-full bg-base-300" aria-hidden="true">
      <div class="h-1.5 bg-primary transition-[width]" :style="{ width: `${total ? (done / total) * 100 : 0}%` }" />
    </div>
  </div>
</template>
