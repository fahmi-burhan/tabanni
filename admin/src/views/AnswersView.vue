<script setup lang="ts">
import { ChevronLeft, ChevronRight, ExternalLink, FileText, LoaderCircle, Search, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, ApiError, STATUS_LABEL, type Answer, type AnswerList, type TabanniStatus } from "../api";

const route = useRoute();
const router = useRouter();

const STATUSES: TabanniStatus[] = ["undetermined", "tabanni", "not_tabanni"];

// Filter disimpan di URL supaya bisa dibuka ulang dan tombol "kembali" berfungsi.
// Bawaan status: belum ditentukan (pekerjaan utama admin); "all" = semua status.
const statusParam = computed(() => String(route.query.status ?? "undetermined"));
const yearParam = computed(() => String(route.query.year ?? ""));
const qParam = computed(() => String(route.query.q ?? ""));
const pageParam = computed(() => Math.max(Number(route.query.page ?? 1) || 1, 1));

const list = ref<AnswerList | null>(null);
const loading = ref(false);
const error = ref("");
const notice = ref("");
const selected = ref<number[]>([]);
const busy = ref(false);
const keyword = ref(qParam.value);

const activeId = ref<number | null>(null);
const active = ref<Answer | null>(null);
const activeLoading = ref(false);
const activeError = ref("");

const totalPages = computed(() => (list.value ? Math.max(Math.ceil(list.value.total / list.value.per_page), 1) : 1));
const allCount = computed(() => (list.value ? STATUSES.reduce((n, s) => n + list.value!.counts[s], 0) : 0));
const pageIds = computed(() => list.value?.items.map((a) => a.id) ?? []);
const allOnPageSelected = computed(() => pageIds.value.length > 0 && pageIds.value.every((id) => selected.value.includes(id)));

function setQuery(patch: Record<string, string | number | undefined>) {
  const next: Record<string, string> = {};
  const merged = { status: statusParam.value, year: yearParam.value, q: qParam.value, page: pageParam.value, ...patch };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === "" || (k === "page" && v === 1) || (k === "status" && v === "undetermined")) continue;
    next[k] = String(v);
  }
  void router.push({ query: next });
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const status = statusParam.value === "all" ? undefined : (statusParam.value as TabanniStatus);
    list.value = await api.answers({ status, year: yearParam.value, q: qParam.value, page: pageParam.value });
    selected.value = selected.value.filter((id) => pageIds.value.includes(id));
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Gagal memuat soal-jawab.";
  } finally {
    loading.value = false;
  }
}

watch(
  () => route.query,
  () => {
    keyword.value = qParam.value;
    selected.value = [];
    void load();
  },
);

async function open(id: number) {
  activeId.value = id;
  activeLoading.value = true;
  activeError.value = "";
  try {
    const a = await api.answer(id);
    if (activeId.value === id) active.value = a;
  } catch (err) {
    activeError.value = err instanceof ApiError ? err.message : "Gagal memuat soal-jawab.";
  } finally {
    activeLoading.value = false;
  }
}

function closeReader() {
  activeId.value = null;
  active.value = null;
}

function toggle(id: number) {
  selected.value = selected.value.includes(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id];
}

function toggleAll() {
  selected.value = allOnPageSelected.value ? [] : [...pageIds.value];
}

async function applyStatus(ids: number[], status: TabanniStatus) {
  busy.value = true;
  notice.value = "";
  try {
    const { changed } = await api.setAnswerStatus(ids, status);
    notice.value = `${changed} soal-jawab ditandai "${STATUS_LABEL[status]}".`;
    selected.value = [];
    if (active.value && ids.includes(active.value.id)) active.value = { ...active.value, tabanni_status: status };
    await load();
    // Halaman kosong setelah item pindah status: mundur satu halaman.
    if (list.value && list.value.items.length === 0 && pageParam.value > 1) setQuery({ page: pageParam.value - 1 });
  } catch (err) {
    notice.value = err instanceof ApiError ? err.message : "Gagal mengubah status.";
  } finally {
    busy.value = false;
  }
}

/** Tetapkan status item yang sedang dibaca, lalu buka item berikutnya di daftar. */
async function setActiveAndNext(status: TabanniStatus) {
  if (!active.value || busy.value) return;
  const before = pageIds.value;
  const index = before.indexOf(active.value.id);
  const id = active.value.id;
  await applyStatus([id], status);
  const after = pageIds.value;
  const nextId = after.includes(id) ? after[after.indexOf(id) + 1] : (after[index] ?? after[after.length - 1]);
  if (nextId !== undefined && nextId !== id) void open(nextId);
}

function step(delta: number) {
  if (activeId.value === null) return;
  const ids = pageIds.value;
  const target = ids[ids.indexOf(activeId.value) + delta];
  if (target !== undefined) void open(target);
}

function onKeydown(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
  if (e.ctrlKey || e.metaKey || e.altKey || activeId.value === null) return;
  const map: Record<string, TabanniStatus> = { "1": "tabanni", "2": "not_tabanni", "3": "undetermined" };
  if (map[e.key]) {
    e.preventDefault();
    void setActiveAndNext(map[e.key]!);
  } else if (e.key === "j") step(1);
  else if (e.key === "k") step(-1);
  else if (e.key === "Escape") closeReader();
}

onMounted(() => {
  void load();
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

const formatDate = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "tanpa tanggal";

/** Potongan hasil pencarian: bagian di antara [ ] ditebalkan. */
const snippetParts = (s: string) => s.split(/(\[[^\]]*\])/).map((part) => ({ hit: part.startsWith("["), text: part.replace(/^\[|\]$/g, "") }));

const chipStyle = (s: TabanniStatus) =>
  s === "tabanni"
    ? "background: var(--ok-bg); color: var(--ok-text)"
    : s === "undetermined"
      ? "background: var(--chip-bg); color: var(--chip-text)"
      : "background: var(--color-base-300); color: var(--muted)";
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <header class="flex flex-col gap-4 border-b border-base-300 bg-base-100 px-6 pb-4 pt-5">
      <div>
        <h1 class="text-2xl font-bold">Soal-jawab</h1>
        <p class="text-muted">Tentukan status tabanni tiap soal-jawab. Yang belum ditentukan tidak ikut dicari oleh MCP.</p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Saring menurut status" class="flex overflow-hidden rounded-lg border border-base-300">
          <button
            v-for="s in ['all', ...STATUSES]"
            :key="s"
            type="button"
            class="flex min-h-11 items-center gap-2 border-r border-base-300 px-3.5 text-sm last:border-r-0"
            :class="statusParam === s ? 'bg-primary font-bold text-primary-content' : 'bg-base-100 hover:bg-base-200'"
            :aria-pressed="statusParam === s"
            @click="setQuery({ status: s, page: 1 })"
          >
            {{ s === "all" ? "Semua" : STATUS_LABEL[s as TabanniStatus] }}
            <span class="tabular-nums opacity-80">{{ list ? (s === "all" ? allCount : list.counts[s as TabanniStatus]) : "–" }}</span>
          </button>
        </div>

        <label class="flex items-center gap-2 text-sm">
          <span class="text-muted">Tahun</span>
          <select
            class="select select-sm h-11 min-h-11 w-36 border-base-300"
            :value="yearParam"
            @change="setQuery({ year: ($event.target as HTMLSelectElement).value, page: 1 })"
          >
            <option value="">Semua tahun</option>
            <option v-for="y in list?.years ?? []" :key="y.year ?? 'none'" :value="y.year ?? 'none'">
              {{ y.year ?? "Tanpa tanggal" }} ({{ y.count }})
            </option>
          </select>
        </label>

        <form role="search" class="flex min-w-[240px] flex-1 items-center gap-2" @submit.prevent="setQuery({ q: keyword.trim(), page: 1 })">
          <label for="cari" class="sr-only">Kata kunci Arab</label>
          <div class="flex h-11 min-w-0 flex-1 items-center rounded-lg border border-base-300 bg-base-100 focus-within:border-primary">
            <Search :size="16" class="text-muted ml-3 shrink-0" aria-hidden="true" />
            <input
              id="cari"
              v-model="keyword"
              dir="rtl"
              lang="ar"
              class="h-full min-w-0 flex-1 bg-transparent px-3 font-arabic text-lg focus:outline-none"
              placeholder="كلمة البحث (٣ أحرف على الأقل)"
            />
            <button
              v-if="qParam"
              type="button"
              class="btn btn-ghost btn-sm mr-1 h-9 w-9 p-0"
              aria-label="Hapus kata kunci"
              @click="keyword = ''; setQuery({ q: '', page: 1 })"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>
          <button type="submit" class="btn btn-primary min-h-11">Cari</button>
        </form>
      </div>
    </header>

    <p v-if="notice && activeId === null" class="mx-6 mt-3 rounded-lg px-4 py-2 text-sm" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
      {{ notice }}
    </p>
    <p v-if="error" class="mx-6 mt-3" role="alert" style="color: var(--chip-text)">{{ error }}</p>

    <main class="grid flex-1 items-start gap-4 px-6 pb-6 pt-4" :class="activeId !== null ? 'xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : ''">
      <!-- Daftar -->
      <section aria-label="Daftar soal-jawab" class="flex flex-col overflow-hidden rounded-box border border-base-300 bg-base-100">
        <div class="flex min-h-14 flex-wrap items-center gap-3 border-b border-base-300 px-4 py-2" :class="selected.length ? 'bg-base-200' : ''">
          <label class="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" class="checkbox checkbox-sm checkbox-primary" :checked="allOnPageSelected" :disabled="!pageIds.length" @change="toggleAll" />
            <span v-if="selected.length" class="font-bold">{{ selected.length }} dipilih</span>
            <span v-else class="text-muted">Pilih semua di halaman ini</span>
          </label>
          <template v-if="selected.length">
            <span class="text-muted text-sm">Tandai:</span>
            <button
              v-for="s in STATUSES"
              :key="s"
              type="button"
              class="btn btn-sm min-h-11 border-base-300 bg-base-100 hover:bg-base-200"
              :disabled="busy"
              @click="applyStatus(selected, s)"
            >
              {{ STATUS_LABEL[s] }}
            </button>
            <button type="button" class="btn btn-ghost btn-sm min-h-11" @click="selected = []">Batal</button>
          </template>
          <span v-else-if="list" class="text-muted ml-auto text-sm">{{ list.total }} soal-jawab</span>
          <LoaderCircle v-if="loading || busy" :size="16" class="text-muted animate-spin" aria-label="Memuat" />
        </div>

        <ul v-if="list && list.items.length" class="divide-y divide-base-300">
          <li
            v-for="a in list.items"
            :key="a.id"
            class="flex items-start gap-3 px-4 py-3"
            :class="activeId === a.id ? 'bg-base-200' : ''"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-sm checkbox-primary mt-2"
              :checked="selected.includes(a.id)"
              :aria-label="`Pilih soal-jawab ${a.id}`"
              @change="toggle(a.id)"
            />
            <button
              type="button"
              class="flex min-w-0 flex-1 flex-col gap-1 text-left"
              :aria-current="activeId === a.id ? 'true' : undefined"
              @click="open(a.id)"
            >
              <span dir="rtl" lang="ar" class="font-arabic w-full text-right text-lg leading-relaxed">{{ a.title }}</span>
              <span
                v-if="a.snippet"
                dir="rtl"
                lang="ar"
                class="font-arabic text-muted w-full text-right text-[15px] leading-relaxed"
              >
                <template v-for="(p, i) in snippetParts(a.snippet)" :key="i"
                  ><mark v-if="p.hit" class="rounded bg-transparent font-bold text-base-content underline decoration-primary decoration-2">{{ p.text }}</mark
                  ><template v-else>{{ p.text }}</template></template
                >
              </span>
              <span class="flex flex-wrap items-center gap-2 text-sm">
                <span class="text-muted">{{ formatDate(a.gregorian_date) }}</span>
                <span class="rounded-full px-2.5 py-0.5 text-xs font-bold" :style="chipStyle(a.tabanni_status)">{{ STATUS_LABEL[a.tabanni_status] }}</span>
              </span>
            </button>
          </li>
        </ul>
        <p v-else-if="list && !loading" class="text-muted px-4 py-10 text-center">
          {{ qParam ? "Tidak ada yang cocok. Coba kata lain (minimal 3 huruf per kata)." : "Tidak ada soal-jawab dengan filter ini." }}
        </p>

        <nav v-if="list && totalPages > 1" aria-label="Halaman daftar" class="flex items-center justify-between gap-3 border-t border-base-300 px-4 py-2">
          <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1" :disabled="pageParam <= 1" @click="setQuery({ page: pageParam - 1 })">
            <ChevronLeft :size="16" aria-hidden="true" />Sebelumnya
          </button>
          <span class="text-muted text-sm">Halaman {{ pageParam }} dari {{ totalPages }}</span>
          <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1" :disabled="pageParam >= totalPages" @click="setQuery({ page: pageParam + 1 })">
            Berikutnya<ChevronRight :size="16" aria-hidden="true" />
          </button>
        </nav>
      </section>

      <!-- Panel baca: di layar lebar berdampingan dengan daftar, di layar sempit menjadi laci kanan. -->
      <div v-if="activeId !== null" class="fixed inset-0 z-20 bg-black/40 xl:hidden" aria-hidden="true" @click="closeReader" />
      <section
        v-if="activeId !== null"
        aria-label="Isi soal-jawab"
        class="flex flex-col overflow-hidden border-base-300 bg-base-100 max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-30 max-xl:w-full max-xl:max-w-2xl max-xl:border-l max-xl:shadow-2xl xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:rounded-box xl:border"
      >
        <div class="flex items-center gap-2 border-b border-base-300 px-4 py-2">
          <FileText :size="16" class="text-muted" aria-hidden="true" />
          <span class="font-bold">Isi soal-jawab</span>
          <span v-if="active" class="rounded-full px-2.5 py-0.5 text-xs font-bold" :style="chipStyle(active.tabanni_status)">
            {{ STATUS_LABEL[active.tabanni_status] }}
          </span>
          <button type="button" class="btn btn-ghost btn-sm ml-auto h-11 w-11 p-0" aria-label="Tutup panel" @click="closeReader">
            <X :size="18" aria-hidden="true" />
          </button>
        </div>

        <p v-if="activeError" class="p-4" role="alert" style="color: var(--chip-text)">{{ activeError }}</p>
        <p v-else-if="!active || activeLoading" class="text-muted p-4">Memuat…</p>
        <template v-else>
          <div class="flex-1 overflow-auto px-6 py-5">
            <div class="text-muted mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span>{{ formatDate(active.gregorian_date) }}</span>
              <span v-if="active.hijri_date" dir="rtl" lang="ar" class="font-arabic">{{ active.hijri_date }}</span>
              <a :href="active.source_url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-primary">
                Sumber<ExternalLink :size="14" aria-hidden="true" />
              </a>
              <a v-if="active.pdf_url" :href="active.pdf_url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-primary">
                PDF<ExternalLink :size="14" aria-hidden="true" />
              </a>
            </div>
            <h2 dir="rtl" lang="ar" class="font-arabic mb-4 text-right text-2xl font-semibold leading-relaxed">{{ active.title }}</h2>
            <div dir="rtl" lang="ar" class="font-arabic whitespace-pre-line text-right text-[19px] leading-[2]">{{ active.text }}</div>
          </div>
          <div class="flex flex-wrap items-center gap-2 border-t border-base-300 bg-base-200 p-3">
            <span class="mr-auto text-sm" :class="notice ? 'font-bold' : 'text-muted'" role="status">
              {{ notice || "1 tabanni · 2 bukan · 3 belum · J/K pindah" }}
            </span>
            <button type="button" class="btn min-h-11 border-base-300 bg-base-100 hover:bg-base-200" :disabled="busy" @click="setActiveAndNext('undetermined')">
              Belum ditentukan
            </button>
            <button type="button" class="btn min-h-11 border-base-300 bg-base-100 hover:bg-base-200" :disabled="busy" @click="setActiveAndNext('not_tabanni')">
              Bukan tabanni
            </button>
            <button type="button" class="btn btn-primary min-h-11" :disabled="busy" @click="setActiveAndNext('tabanni')">Tabanni &amp; lanjut</button>
          </div>
        </template>
      </section>
    </main>
  </div>
</template>
