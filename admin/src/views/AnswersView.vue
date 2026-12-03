<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, ExternalLink, FileText, LoaderCircle, Search, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  api,
  ApiError,
  localTime,
  SECTION_LABEL,
  STATUS_LABEL,
  type Answer,
  type AnswerList,
  type Category,
  type TabanniStatus,
} from "../api";
import { categoryOption, statusChipStyle } from "../ui";

const route = useRoute();
const router = useRouter();

const STATUSES: TabanniStatus[] = ["undetermined", "tabanni", "not_tabanni"];

// Filter disimpan di URL supaya bisa dibuka ulang dan tombol "kembali" berfungsi.
// Bawaan status: belum ditentukan (pekerjaan utama admin); "all" = semua status.
const statusParam = computed(() => String(route.query.status ?? "undetermined"));
const yearParam = computed(() => String(route.query.year ?? ""));
const qParam = computed(() => String(route.query.q ?? ""));
const categoryParam = computed(() => String(route.query.category ?? ""));
const sectionParam = computed(() => String(route.query.section ?? ""));

const suggestedParam = computed(() => String(route.query.suggested ?? ""));

const categories = ref<Category[]>([]);
const categoryName = (id: number) => categories.value.find((c) => c.id === id)?.name ?? `#${id}`;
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

function setQuery(patch: Record<string, string | number | undefined>, replace = false) {
  const next: Record<string, string> = {};
  const merged = {
    status: statusParam.value,
    year: yearParam.value,
    category: categoryParam.value,
    section: sectionParam.value,
    suggested: suggestedParam.value,
    q: qParam.value,
    page: pageParam.value,
    ...patch,
  };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === "" || (k === "page" && v === 1) || (k === "status" && v === "undetermined")) continue;
    next[k] = String(v);
  }
  void (replace ? router.replace({ query: next }) : router.push({ query: next }));
}

// Pencarian otomatis: berjalan setelah berhenti mengetik. Indeksnya butuh minimal 3 huruf per kata.
let searchTimer: ReturnType<typeof setTimeout> | undefined;
const tooShort = computed(() => {
  const words = keyword.value.normalize("NFD").replace(/[\p{M}ـ]/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  return keyword.value.trim() !== "" && !words.some((w) => [...w].length >= 3);
});

function searchNow() {
  clearTimeout(searchTimer);
  const q = keyword.value.trim();
  if (q !== qParam.value && !tooShort.value) setQuery({ q, page: 1 }, true);
}

function searchSoon() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchNow, 400);
}

function clearSearch() {
  keyword.value = "";
  searchNow();
}

let loadSeq = 0;

async function load() {
  const seq = ++loadSeq;
  loading.value = true;
  error.value = "";
  try {
    const status = statusParam.value === "all" ? undefined : (statusParam.value as TabanniStatus);
    const result = await api.answers({
      status,
      year: yearParam.value,
      category: categoryParam.value,
      section: sectionParam.value,
      suggested: suggestedParam.value,
      q: qParam.value,
      page: pageParam.value,
    });
    if (seq !== loadSeq) return; // sudah ada permintaan yang lebih baru
    list.value = result;
    selected.value = selected.value.filter((id) => pageIds.value.includes(id));
  } catch (err) {
    if (seq === loadSeq) error.value = err instanceof ApiError ? err.message : "Gagal memuat soal-jawab.";
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

// Tombol "kembali" mengubah kata kunci di URL; ketikan yang sedang berjalan tidak ditimpa.
watch(qParam, (q) => {
  if (keyword.value.trim() !== q) keyword.value = q;
});

watch(
  () => route.query,
  () => {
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

/** Menambah atau melepas satu kategori pada beberapa soal-jawab sekaligus. */
async function applyCategory(ids: number[], categoryId: number, mode: "add" | "remove") {
  busy.value = true;
  notice.value = "";
  try {
    const { changed } = await api.changeAnswerCategories(ids, mode === "add" ? [categoryId] : [], mode === "remove" ? [categoryId] : []);
    const name = categoryName(categoryId);
    notice.value = mode === "add" ? `Kategori "${name}" diberikan ke ${changed} soal-jawab.` : `Kategori "${name}" dilepas dari ${changed} soal-jawab.`;
    // Dibaca ulang karena status bisa ikut berubah mengikuti kategori.
    if (active.value && ids.includes(active.value.id)) active.value = await api.answer(active.value.id);
    categories.value = await api.categories();
    await load();
  } catch (err) {
    notice.value = err instanceof ApiError ? err.message : "Gagal mengubah kategori.";
  } finally {
    busy.value = false;
  }
}

function onBulkCategory(event: Event, mode: "add" | "remove") {
  const el = event.target as HTMLSelectElement;
  const id = Number(el.value);
  el.value = "";
  if (id) void applyCategory([...selected.value], id, mode);
}

// Usulan kategori: pilih satu kategori, baca daftarnya, tolak yang keliru, lalu setujui sisanya.
const withSuggestions = computed(() => categories.value.filter((c) => c.suggestion_count > 0));
const suggestionTotal = computed(() => withSuggestions.value.reduce((n, c) => n + c.suggestion_count, 0));
const suggested = computed(() => categories.value.find((c) => String(c.id) === suggestedParam.value) ?? null);
/** "Setujui semua" berlaku untuk seluruh usulan kategori, jadi hanya muncul bila daftar tidak sedang disaring lagi. */
const showsAllSuggestions = computed(() => suggested.value !== null && list.value?.total === suggested.value.suggestion_count);
const approveDialog = ref<HTMLDialogElement | null>(null);

function reviewSuggestions(id: string) {
  clearTimeout(searchTimer);
  keyword.value = "";
  setQuery({ suggested: id, status: id ? "all" : "undetermined", year: "", category: "", section: "", q: "", page: 1 });
}

async function decide(action: "approve" | "reject", ids?: number[]) {
  const c = suggested.value;
  if (!c) return;
  approveDialog.value?.close();
  busy.value = true;
  notice.value = "";
  try {
    const { changed } = await api.decideSuggestions(c.id, action, ids);
    notice.value = `${changed} usulan "${c.name}" ${action === "approve" ? "disetujui" : "ditolak"}.`;
    selected.value = [];
    categories.value = await api.categories();
    await load();
    if (list.value && list.value.items.length === 0 && pageParam.value > 1) setQuery({ page: pageParam.value - 1 });
  } catch (err) {
    notice.value = err instanceof ApiError ? err.message : "Gagal menyimpan keputusan.";
  } finally {
    busy.value = false;
  }
}

const activeSuggestions = computed(() => list.value?.items.find((a) => a.id === activeId.value)?.suggestions ?? []);

/** Kategori untuk item yang sedang dibaca: klik chip untuk memasang/melepas. */
function toggleActiveCategory(c: Category) {
  if (!active.value || busy.value) return;
  void applyCategory([active.value.id], c.id, active.value.categories.includes(c.name) ? "remove" : "add");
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
  void api.categories().then((c) => (categories.value = c)).catch(() => {});
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  clearTimeout(searchTimer);
  window.removeEventListener("keydown", onKeydown);
});

const formatDate = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "tanpa tanggal";

/** Potongan hasil pencarian: bagian di antara [ ] ditebalkan. */
const snippetParts = (s: string) => s.split(/(\[[^\]]*\])/).map((part) => ({ hit: part.startsWith("["), text: part.replace(/^\[|\]$/g, "") }));

</script>

<template>
  <div class="flex min-h-screen flex-col">
    <header class="flex flex-col gap-4 border-b border-base-300 bg-base-100 px-4 pb-4 pt-5 sm:px-6">
      <div>
        <h1 class="text-2xl font-bold">Soal-jawab</h1>
        <p class="text-muted">Tentukan status tabanni tiap soal-jawab. Yang belum ditentukan tidak ikut dicari oleh MCP.</p>
        <p v-if="list?.last_check" class="text-muted mt-1 text-sm">
          Situs terakhir diperiksa {{ localTime(list.last_check.checked_at) }}:
          <span v-if="list.last_check.error" style="color: var(--chip-text)">gagal ({{ list.last_check.error }})</span>
          <template v-else>
            {{ list.last_check.added ? `${list.last_check.added} soal-jawab baru` : "tidak ada yang baru"
            }}<span v-if="list.last_check.failed" style="color: var(--chip-text)">, {{ list.last_check.failed }} gagal diunduh</span>
          </template>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Saring menurut status" class="flex flex-wrap gap-2">
          <button
            v-for="s in ['all', ...STATUSES]"
            :key="s"
            type="button"
            class="flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm"
            :class="statusParam === s ? 'border-primary bg-primary font-bold text-primary-content' : 'border-base-300 bg-base-100 hover:bg-base-200'"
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

        <label class="flex items-center gap-2 text-sm">
          <span class="text-muted">Kategori</span>
          <select
            class="select select-sm h-11 min-h-11 w-48 border-base-300"
            :value="categoryParam"
            @change="setQuery({ category: ($event.target as HTMLSelectElement).value, page: 1 })"
          >
            <option value="">Semua kategori</option>
            <option value="none">Belum berkategori</option>
            <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ categoryOption(c) }} ({{ c.answer_count }})</option>
          </select>
        </label>

        <label class="flex items-center gap-2 text-sm">
          <span class="text-muted">Bagian sumber</span>
          <select
            class="select select-sm h-11 min-h-11 w-48 border-base-300"
            :value="sectionParam"
            @change="setQuery({ section: ($event.target as HTMLSelectElement).value, page: 1 })"
          >
            <option value="">Semua bagian</option>
            <option v-for="s in list?.sections ?? []" :key="s.section ?? 'x'" :value="s.section ?? ''" :disabled="!s.section">
              {{ s.section ? SECTION_LABEL[s.section] : "tidak diketahui" }} ({{ s.count }})
            </option>
          </select>
        </label>

        <form role="search" class="min-w-[240px] flex-1" @submit.prevent="searchNow">
          <label for="cari" class="sr-only">Kata kunci Arab</label>
          <div class="field-group flex h-11 items-center rounded-field border border-base-300 bg-base-100">
            <Search :size="16" class="text-muted ml-3 shrink-0" aria-hidden="true" />
            <input
              id="cari"
              v-model="keyword"
              dir="rtl"
              lang="ar"
              autocomplete="off"
              enterkeyhint="search"
              class="field-bare h-full min-w-0 flex-1 bg-transparent px-3 font-arabic text-lg"
              placeholder="كلمة البحث (٣ أحرف على الأقل)"
              @input="searchSoon"
            />
            <span v-if="tooShort" class="text-muted order-first shrink-0 pl-3 text-xs" role="status">min. 3 huruf</span>
            <button
              v-if="keyword"
              type="button"
              class="btn btn-ghost btn-sm mr-1 h-9 w-9 p-0"
              aria-label="Hapus kata kunci"
              @click="clearSearch"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </header>

    <section
      v-if="suggestionTotal || suggested"
      aria-label="Usulan kategori"
      class="mx-4 mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-box border border-primary/40 bg-base-100 p-4 sm:mx-6"
    >
      <div class="min-w-0 flex-[1_1_260px]">
        <div class="font-bold">{{ suggestionTotal }} usulan kategori menunggu persetujuan</div>
        <p class="text-muted text-sm">
          <template v-if="!suggested">Pilih satu kategori untuk memeriksa daftarnya.</template>
          <template v-else-if="!suggested.suggestion_count">Usulan "{{ suggested.name }}" sudah selesai. Pilih kategori lain untuk lanjut.</template>
          <template v-else>
            Centang yang keliru lalu tolak, kemudian setujui sisanya.
            <template v-if="suggested.answer_status">
              Yang belum ditentukan otomatis menjadi <b>{{ STATUS_LABEL[suggested.answer_status] }}</b>.
            </template>
          </template>
        </p>
      </div>
      <select
        class="select h-11 w-full border-base-300 sm:w-64"
        aria-label="Kategori yang diperiksa usulannya"
        :value="suggestedParam"
        @change="reviewSuggestions(($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ suggested ? "Tutup daftar usulan" : "Pilih kategori…" }}</option>
        <option v-for="c in categories.filter((x) => x.suggestion_count || x === suggested)" :key="c.id" :value="String(c.id)">
          {{ c.name }} ({{ c.suggestion_count }})
        </option>
      </select>
      <div v-if="suggested && list?.total" class="flex flex-wrap gap-2 max-sm:w-full">
        <template v-if="selected.length">
          <button type="button" class="btn min-h-11 border-base-300 bg-base-100 max-sm:flex-1" :disabled="busy" @click="decide('reject', selected)">
            <X :size="16" aria-hidden="true" />Tolak {{ selected.length }}
          </button>
          <button type="button" class="btn btn-primary min-h-11 max-sm:flex-1" :disabled="busy" @click="decide('approve', selected)">
            <Check :size="16" aria-hidden="true" />Setujui {{ selected.length }}
          </button>
        </template>
        <button
          v-else-if="showsAllSuggestions"
          type="button"
          class="btn btn-primary min-h-11 max-sm:w-full"
          :disabled="busy"
          @click="approveDialog?.showModal()"
        >
          <Check :size="16" aria-hidden="true" />Setujui semua ({{ suggested.suggestion_count }})
        </button>
      </div>
    </section>

    <dialog ref="approveDialog" class="modal modal-bottom sm:modal-middle" aria-labelledby="judul-setujui">
      <div v-if="suggested" class="modal-box flex flex-col gap-3">
        <h2 id="judul-setujui" class="text-lg font-bold">Setujui {{ suggested.suggestion_count }} usulan "{{ suggested.name }}"?</h2>
        <p>
          Kategori ini dipasang ke semua soal-jawab di daftar.
          <template v-if="suggested.answer_status">
            Yang statusnya belum ditentukan menjadi {{ STATUS_LABEL[suggested.answer_status] }}{{
              suggested.answer_status === "tabanni" ? " dan mulai ikut dicari oleh MCP" : ""
            }}.
          </template>
        </p>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost min-h-11" @click="approveDialog?.close()">Batal</button>
          <button type="button" class="btn btn-primary min-h-11" @click="decide('approve')">Setujui semua</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">tutup</button></form>
    </dialog>

    <p v-if="notice && activeId === null" class="mx-4 mt-3 sm:mx-6 rounded-lg px-4 py-2 text-sm" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
      {{ notice }}
    </p>
    <p v-if="error" class="mx-4 mt-3 sm:mx-6" role="alert" style="color: var(--chip-text)">{{ error }}</p>

    <main class="grid flex-1 items-start gap-4 px-4 pb-6 pt-4 sm:px-6" :class="activeId !== null ? 'xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : ''">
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
            <select
              class="select select-sm h-11 min-h-11 w-44 border-base-300"
              aria-label="Beri kategori ke yang dipilih"
              :disabled="busy || !categories.length"
              @change="onBulkCategory($event, 'add')"
            >
              <option value="">Beri kategori…</option>
              <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ categoryOption(c) }}</option>
            </select>
            <select
              class="select select-sm h-11 min-h-11 w-44 border-base-300"
              aria-label="Lepas kategori dari yang dipilih"
              :disabled="busy || !categories.length"
              @change="onBulkCategory($event, 'remove')"
            >
              <option value="">Lepas kategori…</option>
              <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ categoryOption(c) }}</option>
            </select>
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
                <span class="rounded-full px-2.5 py-0.5 text-xs font-bold" :style="statusChipStyle(a.tabanni_status)">{{ STATUS_LABEL[a.tabanni_status] }}</span>
                <span v-if="a.source_section" class="text-muted text-xs">{{ SECTION_LABEL[a.source_section] }}</span>
                <span v-for="c in a.categories" :key="c" class="rounded-full bg-base-200 px-2.5 py-0.5 text-xs">{{ c }}</span>
                <span
                  v-for="c in a.suggestions"
                  :key="`usulan-${c}`"
                  class="text-muted rounded-full border border-dashed border-current px-2.5 py-0.5 text-xs"
                  >usulan: {{ c }}</span
                >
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
          <span v-if="active" class="rounded-full px-2.5 py-0.5 text-xs font-bold" :style="statusChipStyle(active.tabanni_status)">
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
              <span v-if="active.source_section">Bagian: {{ SECTION_LABEL[active.source_section] }}</span>
            </div>
            <div v-if="categories.length" role="group" aria-label="Kategori soal-jawab ini" class="mb-4 flex flex-wrap gap-1.5">
              <button
                v-for="c in categories"
                :key="c.id"
                type="button"
                class="flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm"
                :class="[
                  active.categories.includes(c.name) ? 'border-primary bg-primary text-primary-content' : 'bg-base-100 hover:bg-base-200',
                  !active.categories.includes(c.name) && (activeSuggestions.includes(c.name) ? 'border-dashed border-primary' : 'border-base-300'),
                ]"
                :aria-pressed="active.categories.includes(c.name)"
                :disabled="busy"
                :title="activeSuggestions.includes(c.name) ? 'Diusulkan. Klik untuk menyetujui.' : c.description || undefined"
                @click="toggleActiveCategory(c)"
              >
                <Check v-if="active.categories.includes(c.name)" :size="14" aria-hidden="true" />{{ c.name }}
              </button>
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
