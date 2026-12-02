<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api, ApiError, type Book } from "../api";

const books = ref<Book[]>([]);
const error = ref("");
const loading = ref(true);

onMounted(async () => {
  try {
    books.value = await api.books();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Gagal memuat daftar kitab.";
  } finally {
    loading.value = false;
  }
});

const percent = (b: Book) => (b.page_count === 0 ? 0 : Math.round((b.reviewed_count / b.page_count) * 100));
const continuePdf = (b: Book) => b.first_unreviewed_pdf ?? 1;
const statusLabel: Record<string, string> = { tabanni: "tabanni", not_tabanni: "bukan tabanni", undetermined: "belum ditentukan" };
</script>

<template>
  <main class="flex flex-col gap-5 p-4 sm:p-6 md:p-8">
    <header>
      <h1 class="text-2xl font-bold">Koreksi halaman</h1>
      <p class="text-muted">Pilih kitab, lalu lanjutkan dari halaman pertama yang belum dikoreksi.</p>
    </header>

    <p v-if="loading" class="text-muted">Memuat…</p>
    <p v-else-if="error" role="alert" style="color: var(--chip-text)">{{ error }}</p>

    <ul v-else class="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr))]">
      <li v-for="b in books" :key="b.slug" class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-5">
        <div class="flex flex-col gap-1">
          <span class="text-muted text-sm">{{ b.alt_title ?? b.slug }}</span>
          <span dir="rtl" lang="ar" class="font-arabic text-right text-xl font-semibold leading-relaxed">{{ b.title }}</span>
        </div>
        <div class="text-muted flex flex-wrap gap-x-3 gap-y-1 text-sm">
          <span>{{ b.type }}</span>
          <span>·</span>
          <span>{{ statusLabel[b.tabanni_status] ?? b.tabanni_status }}</span>
          <span>·</span>
          <span>{{ b.page_count }} halaman</span>
        </div>
        <div class="flex items-center gap-3">
          <div
            class="h-1.5 flex-1 overflow-hidden rounded-full bg-base-300"
            role="img"
            :aria-label="`${b.reviewed_count} dari ${b.page_count} halaman sudah dikoreksi`"
          >
            <div class="h-1.5 bg-primary" :style="{ width: `${percent(b)}%` }" />
          </div>
          <span class="text-muted whitespace-nowrap text-sm">{{ b.reviewed_count }} / {{ b.page_count }} dikoreksi</span>
        </div>
        <div class="flex flex-wrap gap-2">
          <RouterLink :to="`/koreksi/${b.slug}/${continuePdf(b)}`" class="btn btn-primary min-h-11 no-underline max-sm:flex-1">
            {{ b.first_unreviewed_pdf === null ? "Tinjau ulang" : "Lanjut koreksi" }}
          </RouterLink>
          <RouterLink
            :to="`/koreksi/${b.slug}`"
            class="btn min-h-11 border-base-300 bg-base-100 text-primary no-underline hover:bg-base-200 max-sm:flex-1"
          >
            Daftar halaman
          </RouterLink>
        </div>
      </li>
    </ul>
  </main>
</template>
