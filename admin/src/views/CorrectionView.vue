<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, Image as ImageIcon, LoaderCircle, MoveHorizontal, Type, Undo2, ZoomIn, ZoomOut } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from "vue-router";
import { api, ApiError, imageUrl, type Page } from "../api";

const props = defineProps<{ slug: string; pdf: number }>();
const router = useRouter();

const page = ref<Page | null>(null);
const text = ref("");
const savedText = ref("");
const loadError = ref("");
const saveState = ref<"idle" | "saving" | "saved" | "error">("idle");
const saveMessage = ref("");
const notice = ref("");
const jump = ref("");
const zoom = ref(100);
const fitWidth = ref(true);
const textarea = ref<HTMLTextAreaElement | null>(null);
/** Layar sempit (< lg): hanya satu panel yang tampil, dipilih dengan tombol Gambar/Teks. */
const mobilePane = ref<"image" | "text">("text");

const dirty = computed(() => page.value !== null && text.value !== savedText.value);
const reviewed = computed(() => page.value?.review_status === "reviewed");
const progress = computed(() =>
  page.value && page.value.page_count > 0 ? Math.round((page.value.reviewed_count / page.value.page_count) * 100) : 0,
);

async function load(pdf: number) {
  loadError.value = "";
  notice.value = "";
  try {
    const p = await api.page(props.slug, pdf);
    page.value = p;
    text.value = p.text;
    savedText.value = p.text;
    jump.value = p.printed_page ?? "";
    saveState.value = "idle";
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Gagal memuat halaman.";
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let inflight: Promise<Page | null> | null = null;

async function save(reviewStatus?: "reviewed" | "unreviewed"): Promise<Page | null> {
  if (!page.value) return null;
  if (timer) clearTimeout(timer);
  if (inflight) await inflight;
  const draft = text.value;
  saveState.value = "saving";
  inflight = api
    .savePage(props.slug, page.value.pdf_page, draft, reviewStatus)
    .then((p) => {
      page.value = p;
      savedText.value = p.text;
      if (text.value.trim() === p.text) text.value = p.text;
      saveState.value = "saved";
      saveMessage.value = `Tersimpan · ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
      return p;
    })
    .catch((err: unknown) => {
      saveState.value = "error";
      saveMessage.value = err instanceof ApiError ? err.message : "Gagal menyimpan. Periksa koneksi.";
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

// Simpan otomatis 1,5 detik setelah berhenti mengetik.
watch(text, () => {
  if (!dirty.value) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void save(), 1500);
});

async function markAndNext() {
  const p = await save("reviewed");
  if (!p) return;
  if (p.next_unreviewed_pdf !== null) await router.push(`/koreksi/${props.slug}/${p.next_unreviewed_pdf}`);
  else notice.value = "Semua halaman kitab ini sudah dikoreksi.";
}

async function unmark() {
  await save("unreviewed");
}

async function goJump() {
  const value = jump.value.trim();
  if (!value) return;
  try {
    const { pdf_page } = await api.findPrinted(props.slug, value);
    await router.push(`/koreksi/${props.slug}/${pdf_page}`);
  } catch (err) {
    notice.value = err instanceof ApiError ? err.message : "Halaman tidak ditemukan.";
  }
}

/** Menyisipkan penanda di posisi kursor; bila ada teks terpilih, teks itu dibungkus. */
function insert(before: string, after = "") {
  const el = textarea.value;
  if (!el) return;
  const { selectionStart: s, selectionEnd: e, value } = el;
  const selected = value.slice(s, e);
  text.value = value.slice(0, s) + before + selected + after + value.slice(e);
  void nextTick(() => {
    el.focus();
    const cursor = selected ? s + before.length + selected.length + after.length : s + before.length;
    el.setSelectionRange(cursor, cursor);
  });
}

/** Menjadikan baris tempat kursor berada judul bagian (## …). */
function heading() {
  const el = textarea.value;
  if (!el) return;
  const { selectionStart: s, value } = el;
  const lineStart = value.lastIndexOf("\n", s - 1) + 1;
  const line = value.slice(lineStart);
  if (line.startsWith("## ")) return;
  text.value = value.slice(0, lineStart) + "## " + value.slice(lineStart);
  void nextTick(() => {
    el.focus();
    el.setSelectionRange(s + 3, s + 3);
  });
}

const markers = [
  { label: "﴿ ﴾", title: "Ayat", arabic: true, run: () => insert("﴿", "﴾") },
  { label: "« »", title: "Hadis", arabic: false, run: () => insert("«", "»") },
  { label: "۞", title: "Pemisah ayat", arabic: false, run: () => insert(" ۞ ") },
  { label: "—", title: "Garis kurung", arabic: false, run: () => insert(" — ") },
  { label: "B", title: "Cetak tebal", arabic: false, bold: true, run: () => insert("**", "**") },
  { label: "H2", title: "Judul bagian", arabic: false, bold: true, run: heading },
  { label: "ﷺ", title: "Shalawat", arabic: true, run: () => insert("ﷺ") },
];

// Geser gambar dengan menyeret (mouse). Di layar sentuh, gulir bawaan browser sudah cukup.
const viewer = ref<HTMLDivElement | null>(null);
const dragging = ref(false);
let drag = { x: 0, y: 0, left: 0, top: 0, id: -1 };

function startDrag(e: PointerEvent) {
  if (e.pointerType !== "mouse" || e.button !== 0 || !viewer.value) return;
  drag = { x: e.clientX, y: e.clientY, left: viewer.value.scrollLeft, top: viewer.value.scrollTop, id: e.pointerId };
  dragging.value = true;
  viewer.value.setPointerCapture(e.pointerId);
  e.preventDefault();
}

function moveDrag(e: PointerEvent) {
  if (!dragging.value || e.pointerId !== drag.id || !viewer.value) return;
  viewer.value.scrollLeft = drag.left - (e.clientX - drag.x);
  viewer.value.scrollTop = drag.top - (e.clientY - drag.y);
}

function endDrag(e: PointerEvent) {
  if (e.pointerId !== drag.id) return;
  dragging.value = false;
  viewer.value?.releasePointerCapture(e.pointerId);
}

function zoomBy(step: number) {
  fitWidth.value = false;
  zoom.value = Math.min(300, Math.max(50, zoom.value + step));
}

function onKeydown(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === "s") {
    e.preventDefault();
    void save();
  } else if (e.key === "Enter") {
    e.preventDefault();
    void markAndNext();
  }
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}

onMounted(() => {
  void load(props.pdf);
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("beforeunload", onBeforeUnload);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("beforeunload", onBeforeUnload);
  if (timer) clearTimeout(timer);
});

// Sebelum pindah halaman, simpan dulu perubahan yang belum tersimpan.
onBeforeRouteUpdate(async (to) => {
  if (dirty.value && !(await save())) return false;
  await load(Number(to.params.pdf));
  return true;
});
onBeforeRouteLeave(async () => {
  if (dirty.value && !(await save())) return false;
  return true;
});
</script>

<template>
  <div class="flex min-h-screen flex-col lg:h-screen lg:min-h-0">
    <p v-if="loadError" class="p-8" role="alert" style="color: var(--chip-text)">{{ loadError }}</p>

    <template v-else-if="page">
      <!-- Atas: judul kitab dan progress memanjang. Navigasi dan status ada di bilah bawah panel. -->
      <section
        aria-label="Kitab yang sedang dikoreksi"
        class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-base-300 bg-base-100 px-4 py-3 sm:px-6"
      >
        <div class="flex min-w-0 flex-[1_1_auto] flex-col gap-0.5 lg:max-w-[50%] lg:flex-none">
          <div class="text-muted truncate text-sm">
            <RouterLink to="/koreksi" class="text-muted">Kitab</RouterLink> /
            <RouterLink :to="`/koreksi/${slug}`" class="text-muted" title="Daftar halaman">{{ page.book.alt_title ?? page.book.slug }}</RouterLink>
          </div>
          <div dir="rtl" lang="ar" class="font-arabic truncate text-right text-[22px] font-semibold">{{ page.book.title }}</div>
        </div>
        <div class="flex min-w-[240px] flex-[1_1_280px] items-center gap-3">
          <span
            class="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold lg:hidden"
            :style="reviewed ? 'background: var(--ok-bg); color: var(--ok-text)' : 'background: var(--chip-bg); color: var(--chip-text)'"
          >
            {{ reviewed ? "Sudah dikoreksi" : "Belum dikoreksi" }}
          </span>
          <div
            class="h-1.5 flex-1 overflow-hidden rounded-full bg-base-300"
            role="img"
            :aria-label="`${page.reviewed_count} dari ${page.page_count} halaman sudah dikoreksi`"
          >
            <div class="h-1.5 bg-primary transition-[width]" :style="{ width: `${progress}%` }" />
          </div>
          <span class="text-muted whitespace-nowrap text-sm">{{ page.reviewed_count }} / {{ page.page_count }} dikoreksi</span>
        </div>
      </section>

      <p v-if="notice" class="mx-4 mt-3 rounded-lg px-4 py-2 text-sm sm:mx-6" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
        {{ notice }}
      </p>

      <div role="tablist" aria-label="Tampilkan panel" class="mx-4 mt-3 grid grid-cols-2 overflow-hidden rounded-lg border border-base-300 sm:mx-6 lg:hidden">
        <button
          v-for="p in [
            { key: 'image', label: 'Gambar', icon: ImageIcon },
            { key: 'text', label: 'Teks', icon: Type },
          ] as const"
          :key="p.key"
          type="button"
          role="tab"
          :aria-selected="mobilePane === p.key"
          class="flex min-h-11 items-center justify-center gap-2 text-sm"
          :class="mobilePane === p.key ? 'bg-primary font-bold text-primary-content' : 'bg-base-100'"
          @click="mobilePane = p.key"
        >
          <component :is="p.icon" :size="16" aria-hidden="true" />{{ p.label }}
        </button>
      </div>

      <!--
        Layar lebar: dua kolom pas setinggi layar; baris kedua berisi bilah bawah tiap panel.
        Layar sempit: satu panel, dan bilah bawah menjadi satu bilah yang menempel di bawah layar.
      -->
      <main
        class="flex flex-1 flex-col gap-4 px-4 pt-4 sm:px-6 lg:grid lg:min-h-0 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-x-4 lg:gap-y-0 lg:pb-5"
      >
        <section
          aria-label="Gambar asli"
          class="flex min-h-0 flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 lg:col-start-1 lg:row-start-1 lg:rounded-b-none"
          :class="mobilePane === 'image' ? '' : 'max-lg:hidden'"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-base-300 px-3 py-2">
            <span class="font-bold">Gambar asli</span>
            <div class="flex items-center gap-1">
              <button type="button" class="btn btn-ghost btn-sm h-9 w-9 p-0" aria-label="Perkecil gambar" @click="zoomBy(-20)">
                <ZoomOut :size="16" aria-hidden="true" />
              </button>
              <span class="text-muted min-w-12 text-center text-sm">{{ fitWidth ? "Pas" : `${zoom}%` }}</span>
              <button type="button" class="btn btn-ghost btn-sm h-9 w-9 p-0" aria-label="Perbesar gambar" @click="zoomBy(20)">
                <ZoomIn :size="16" aria-hidden="true" />
              </button>
              <button type="button" class="btn btn-ghost btn-sm h-9 gap-1" :aria-pressed="fitWidth" @click="fitWidth = true; zoom = 100">
                <MoveHorizontal :size="16" aria-hidden="true" />Pas lebar
              </button>
            </div>
          </div>
          <div
            ref="viewer"
            class="h-[calc(100dvh-330px)] min-h-[420px] select-none overflow-auto p-4 lg:h-auto lg:min-h-0 lg:flex-1"
            :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
            style="background: var(--img-bg)"
            title="Seret untuk menggeser gambar"
            @pointerdown="startDrag"
            @pointermove="moveDrag"
            @pointerup="endDrag"
            @pointercancel="endDrag"
          >
            <img
              draggable="false"
              :key="page.pdf_page"
              :src="imageUrl(slug, page.pdf_page)"
              :alt="`Gambar halaman PDF ${page.pdf_page}`"
              class="mx-auto block max-w-none bg-white shadow"
              :style="{ width: fitWidth ? '100%' : `${zoom}%` }"
            />
          </div>
        </section>

        <section
          aria-label="Transkripsi"
          class="flex min-h-0 flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 lg:col-start-2 lg:row-start-1 lg:rounded-b-none"
          :class="mobilePane === 'text' ? '' : 'max-lg:hidden'"
        >
          <div class="flex flex-wrap items-center gap-1.5 border-b border-base-300 px-3 py-2">
            <label for="teks" class="mr-2 font-bold">Transkripsi</label>
            <button
              v-for="m in markers"
              :key="m.title"
              type="button"
              class="btn btn-sm h-9 min-w-11 border-base-300 bg-base-100 text-base-content hover:bg-base-200"
              :class="[m.arabic ? 'font-arabic text-base' : '', m.bold ? 'font-bold' : '']"
              :title="m.title"
              :aria-label="m.title"
              @click="m.run"
            >
              {{ m.label }}
            </button>
            <span
              class="text-muted ml-auto flex items-center gap-1.5 text-sm"
              role="status"
              title="Tersimpan otomatis setelah berhenti mengetik. Ctrl+S untuk menyimpan saat itu juga."
            >
              <LoaderCircle v-if="saveState === 'saving'" :size="14" class="animate-spin" aria-hidden="true" />
              <template v-if="saveState === 'saving'">Menyimpan…</template>
              <template v-else-if="saveState === 'error'"><span style="color: var(--chip-text)">{{ saveMessage }}</span></template>
              <template v-else-if="dirty">Belum tersimpan</template>
              <template v-else-if="saveState === 'saved'">{{ saveMessage }}</template>
            </span>
          </div>
          <textarea
            id="teks"
            ref="textarea"
            v-model="text"
            dir="rtl"
            lang="ar"
            spellcheck="false"
            class="h-[calc(100dvh-330px)] min-h-[420px] w-full resize-none bg-base-100 px-4 py-5 font-arabic text-[21px] leading-[2.1] text-base-content focus:outline-none sm:px-6 lg:h-auto lg:min-h-0 lg:flex-1"
          />
        </section>

        <!-- Bilah bawah: di layar lebar terbelah ke bawah tiap panel (lg:contents), di layar sempit menempel di bawah layar. -->
        <div
          class="max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:-mx-4 max-lg:mt-auto max-lg:flex max-lg:items-center max-lg:gap-2 max-lg:border-t max-lg:border-base-300 max-lg:bg-base-100 max-lg:px-4 max-lg:py-2 sm:max-lg:-mx-6 sm:max-lg:px-6 md:max-lg:bottom-0 lg:contents"
        >
          <div
            class="flex items-center gap-3 lg:col-start-1 lg:row-start-2 lg:min-h-16 lg:rounded-b-box lg:border lg:border-t-0 lg:border-base-300 lg:bg-base-200 lg:px-3"
          >
            <div role="group" aria-label="Navigasi halaman" class="flex items-center overflow-hidden rounded-lg border border-base-300 bg-base-100">
              <RouterLink
                v-if="page.previous_pdf !== null"
                :to="`/koreksi/${slug}/${page.previous_pdf}`"
                aria-label="Halaman sebelumnya"
                class="flex h-11 w-11 items-center justify-center border-r border-base-300 text-primary"
              >
                <ChevronLeft :size="18" aria-hidden="true" />
              </RouterLink>
              <span v-else class="flex h-11 w-11 items-center justify-center border-r border-base-300 opacity-30" aria-hidden="true">
                <ChevronLeft :size="18" />
              </span>
              <form class="flex items-center" @submit.prevent="goJump">
                <label for="lompat" class="text-muted pl-3 pr-2 text-sm">Hal.</label>
                <input
                  id="lompat"
                  v-model="jump"
                  inputmode="numeric"
                  class="h-8 w-12 rounded-md border border-base-300 bg-base-200 text-center font-bold"
                  :placeholder="page.printed_page ?? '–'"
                />
              </form>
              <span class="text-muted pl-2 pr-3 text-sm max-sm:hidden">PDF {{ page.pdf_page }} / {{ page.page_count }}</span>
              <span class="w-2 sm:hidden" aria-hidden="true" />
              <RouterLink
                v-if="page.next_pdf !== null"
                :to="`/koreksi/${slug}/${page.next_pdf}`"
                aria-label="Halaman berikutnya"
                class="flex h-11 w-11 items-center justify-center border-l border-base-300 text-primary"
              >
                <ChevronRight :size="18" aria-hidden="true" />
              </RouterLink>
              <span v-else class="flex h-11 w-11 items-center justify-center border-l border-base-300 opacity-30" aria-hidden="true">
                <ChevronRight :size="18" />
              </span>
            </div>
            <span
              class="inline-flex items-center rounded-full px-3 py-1.5 text-sm font-bold max-lg:hidden"
              :style="reviewed ? 'background: var(--ok-bg); color: var(--ok-text)' : 'background: var(--chip-bg); color: var(--chip-text)'"
            >
              {{ reviewed ? "Sudah dikoreksi" : "Belum dikoreksi" }}
            </span>
          </div>

          <div
            class="flex items-center justify-end gap-2 max-lg:ml-auto lg:col-start-2 lg:row-start-2 lg:min-h-16 lg:rounded-b-box lg:border lg:border-t-0 lg:border-base-300 lg:bg-base-200 lg:px-3"
          >
            <button
              v-if="reviewed"
              type="button"
              class="btn btn-ghost min-h-11 gap-2 max-sm:w-11 max-sm:p-0"
              aria-label="Batalkan tanda koreksi"
              title="Kembalikan status halaman ini ke belum dikoreksi"
              @click="unmark"
            >
              <Undo2 :size="16" aria-hidden="true" /><span class="max-sm:hidden">Batalkan tanda</span>
            </button>
            <button
              type="button"
              class="btn btn-primary min-h-11 gap-2"
              title="Tandai sudah dikoreksi, lalu buka halaman berikutnya yang belum dikoreksi (Ctrl+Enter)"
              @click="markAndNext"
            >
              <Check :size="18" aria-hidden="true" />Tandai koreksi
            </button>
          </div>
        </div>
      </main>
    </template>

    <p v-else class="text-muted p-8">Memuat halaman…</p>
  </div>
</template>
