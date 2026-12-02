<script setup lang="ts">
import { useRoute } from "vue-router";

const route = useRoute();
</script>

<template>
  <main class="p-6 md:p-8">
    <h1 class="mb-2 text-2xl font-bold">{{ route.meta.title }}</h1>
    <p class="text-muted max-w-prose">
      {{ route.meta.section }} akan tersedia di tahap 6b. Untuk sementara, gunakan perintah di terminal (lihat
      <code>docs/REMOTE-MCP.md</code> dan PRD).
    </p>
  </main>
</template>
