<script setup lang="ts">
import { PenLine } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { api, ApiError, localTime, type PageList } from "../api";

const props = defineProps<{ slug: string }>();
const route = useRoute();

const data = ref<PageList | null>(null);
const error = ref("");

onMounted(async () => {
  try {
    data.value = await api.pages(props.slug);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Gagal memuat daftar halaman.";
  }
});

type Filter = "all" | "unreviewed" | "reviewed";
// Bawaan: belum dikoreksi (pekerjaan yang tersisa). Disimpan di URL supaya tombol kembali berfungsi.
const filter = computed<Filter>(() => {
  const q = route.query.status;
  return q === "all" || q === "reviewed" ? q : "unreviewed";
});
const filters = computed(() => {
  const d = data.value;
  const reviewed = d?.reviewed_count ?? 0;
  const total = d?.page_count ?? 0;
  return [
    { key: "unreviewed" as const, label: "Belum dikoreksi", count: total - reviewed },
    { key: "reviewed" as const, label: "Sudah dikoreksi", count: reviewed },
    { key: "all" as const, label: "Semua", count: total },
  ];
});
const shown = computed(() =>
  (data.value?.pages ?? []).filter((p) => filter.value === "all" || p.review_status === filter.value),
);
const progress = computed(() =>
  data.value && data.value.page_count > 0 ? Math.round((data.value.reviewed_count / data.value.page_count) * 100) : 0,
);
const firstUnreviewed = computed(() => data.value?.pages.find((p) => p.review_status === "unreviewed")?.pdf_page ?? null);
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <p v-if="error" class="p-8" role="alert" style="color: var(--chip-text)">{{ error }}</p>
    <p v-else-if="!data" class="text-muted p-8">Memuat…</p>

    <template v-else>
      <section
        aria-label="Kitab"
        class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-base-300 bg-base-100 px-4 pb-3.5 pt-4 sm:px-6"
      >
        <div class="flex min-w-0 flex-[1_1_320px] flex-col gap-0.5">
          <div class="text-muted text-sm">
            <RouterLink to="/koreksi" class="text-muted">Kitab</RouterLink> / {{ data.book.alt_title ?? data.book.slug }}
          </div>
          <div dir="rtl" lang="ar" class="font-arabic text-right text-[22px] font-semibold">{{ data.book.title }}</div>
        </div>
        <RouterLink
          v-if="firstUnreviewed !== null"
          :to="`/koreksi/${slug}/${firstUnreviewed}`"
          class="btn btn-primary min-h-11 gap-2 no-underline max-sm:w-full"
        >
          <PenLine :size="16" aria-hidden="true" />Lanjut koreksi
        </RouterLink>
        <div class="flex flex-[1_1_100%] items-center gap-3">
          <div
            class="h-1.5 flex-1 overflow-hidden rounded-full bg-base-300"
            role="img"
            :aria-label="`${data.reviewed_count} dari ${data.page_count} halaman sudah dikoreksi`"
          >
            <div class="h-1.5 bg-primary" :style="{ width: `${progress}%` }" />
          </div>
          <span class="text-muted whitespace-nowrap text-sm">{{ data.reviewed_count }} / {{ data.page_count }} dikoreksi</span>
        </div>
      </section>

      <main class="flex flex-col gap-4 px-4 pb-6 pt-4 sm:px-6">
        <div role="group" aria-label="Saring halaman" class="flex flex-wrap gap-2">
          <RouterLink
            v-for="f in filters"
            :key="f.key"
            :to="{ query: f.key === 'unreviewed' ? {} : { status: f.key } }"
            replace
            class="flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm no-underline"
            :class="filter === f.key ? 'border-primary bg-primary font-bold text-primary-content' : 'border-base-300 bg-base-100 text-base-content hover:bg-base-200'"
            :aria-current="filter === f.key ? 'true' : undefined"
          >
            {{ f.label }} <span class="tabular-nums opacity-80">{{ f.count }}</span>
          </RouterLink>
        </div>

        <p v-if="!shown.length" class="text-muted rounded-box border border-base-300 bg-base-100 px-4 py-10 text-center">
          {{ filter === "unreviewed" ? "Semua halaman kitab ini sudah dikoreksi." : "Tidak ada halaman dengan filter ini." }}
        </p>

        <ul v-else class="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr))]">
          <li v-for="p in shown" :key="p.pdf_page">
            <RouterLink
              :to="`/koreksi/${slug}/${p.pdf_page}`"
              class="flex h-full flex-col gap-1.5 rounded-box border border-base-300 border-l-4 bg-base-100 p-3.5 text-base-content no-underline transition-colors hover:bg-base-200"
              :style="{ borderLeftColor: p.review_status === 'reviewed' ? 'var(--color-primary)' : 'var(--chip-text)' }"
              :aria-label="`Halaman ${p.printed_page ?? 'tanpa nomor'}, PDF ${p.pdf_page}, ${p.review_status === 'reviewed' ? 'sudah' : 'belum'} dikoreksi`"
            >
              <span class="flex items-center gap-2 text-sm">
                <span class="font-bold">{{ p.printed_page ? `Hal. ${p.printed_page}` : "Tanpa nomor" }}</span>
                <span class="text-muted">PDF {{ p.pdf_page }}</span>
                <span
                  class="ml-auto whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold"
                  :style="p.review_status === 'reviewed' ? 'background: var(--ok-bg); color: var(--ok-text)' : 'background: var(--chip-bg); color: var(--chip-text)'"
                >
                  {{ p.review_status === "reviewed" ? "sudah" : "belum" }}
                </span>
              </span>
              <span v-if="p.chapter" dir="rtl" lang="ar" class="font-arabic truncate text-right font-semibold">{{ p.chapter }}</span>
              <span dir="rtl" lang="ar" class="font-arabic text-muted line-clamp-2 text-right text-[15px] leading-relaxed">
                {{ p.preview || "(halaman kosong)" }}
              </span>
              <span v-if="p.reviewed_at" class="text-muted text-xs">Dikoreksi {{ localTime(p.reviewed_at) }}</span>
            </RouterLink>
          </li>
        </ul>
      </main>
    </template>
  </div>
</template>
