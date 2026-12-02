<script setup lang="ts">
import { Check, LoaderCircle, Pencil, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { api, ApiError, STATUS_LABEL, type BookDetail, type BookFields, type Category, type Edition, type TabanniStatus } from "../api";

const props = defineProps<{ slug: string }>();

const book = ref<BookDetail | null>(null);
const categories = ref<Category[]>([]);
const form = ref<BookFields | null>(null);
const saved = ref("");
const loadError = ref("");
const saveState = ref<"idle" | "saving" | "saved" | "error">("idle");
const saveMessage = ref("");
const notice = ref("");
const busy = ref(false);

const snapshot = (f: BookFields | null) => JSON.stringify(f && { ...f, category_ids: [...f.category_ids].sort((a, b) => a - b) });
const dirty = computed(() => form.value !== null && snapshot(form.value) !== saved.value);
const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

function fill(b: BookDetail) {
  book.value = b;
  form.value = {
    type: b.type,
    tabanni_status: b.tabanni_status,
    title: b.title,
    alt_title: b.alt_title,
    author: b.author,
    description: b.description,
    category_ids: [...b.category_ids],
  };
  saved.value = snapshot(form.value);
}

onMounted(async () => {
  try {
    const [b, c] = await Promise.all([api.book(props.slug), api.categories()]);
    categories.value = c;
    fill(b);
  } catch (err) {
    loadError.value = message(err, "Gagal memuat kitab.");
  }
  window.addEventListener("beforeunload", onBeforeUnload);
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", onBeforeUnload));

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
onBeforeRouteLeave(() => !dirty.value || window.confirm("Perubahan belum disimpan. Tinggalkan halaman ini?"));

async function save() {
  if (!form.value || busy.value) return;
  busy.value = true;
  saveState.value = "saving";
  try {
    fill(await api.updateBook(props.slug, form.value));
    saveState.value = "saved";
    saveMessage.value = `Tersimpan · ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (err) {
    saveState.value = "error";
    saveMessage.value = message(err, "Gagal menyimpan.");
  } finally {
    busy.value = false;
  }
}

function toggleCategory(id: number) {
  if (!form.value) return;
  const ids = form.value.category_ids;
  form.value.category_ids = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

// Edisi
const editingEdition = ref<number | null>(null);
const edName = ref("");
const edPublisher = ref("");
const edYear = ref("");
const activateDialog = ref<HTMLDialogElement | null>(null);
const toActivate = ref<Edition | null>(null);

function startEditEdition(e: Edition) {
  editingEdition.value = e.id;
  edName.value = e.name;
  edPublisher.value = e.publisher ?? "";
  edYear.value = e.year ?? "";
}

/** Data edisi disimpan sendiri; isian kitab yang belum disimpan tidak ikut tertimpa. */
function applyEditions(b: BookDetail) {
  if (book.value) book.value = { ...book.value, editions: b.editions };
}

async function saveEdition(e: Edition) {
  busy.value = true;
  try {
    applyEditions(await api.updateEdition(e.id, { name: edName.value.trim(), publisher: edPublisher.value.trim() || null, year: edYear.value.trim() || null }));
    editingEdition.value = null;
    notice.value = "Data edisi disimpan.";
  } catch (err) {
    notice.value = message(err, "Gagal menyimpan edisi.");
  } finally {
    busy.value = false;
  }
}

function askActivate(e: Edition) {
  toActivate.value = e;
  activateDialog.value?.showModal();
}

async function confirmActivate() {
  const e = toActivate.value;
  activateDialog.value?.close();
  if (!e) return;
  busy.value = true;
  try {
    applyEditions(await api.activateEdition(e.id));
    notice.value = `Edisi "${e.name}" sekarang aktif.`;
  } catch (err) {
    notice.value = message(err, "Gagal mengaktifkan edisi.");
  } finally {
    busy.value = false;
  }
}

const TYPES = ["kitab", "nashrah"] as const;
const STATUSES: TabanniStatus[] = ["tabanni", "not_tabanni", "undetermined"];
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <p v-if="loadError" class="p-8" role="alert" style="color: var(--chip-text)">{{ loadError }}</p>
    <p v-else-if="!book || !form" class="text-muted p-8">Memuat…</p>

    <template v-else>
      <header class="flex flex-col gap-0.5 border-b border-base-300 bg-base-100 px-4 pb-4 pt-5 sm:px-6">
        <div class="text-muted text-sm">
          <RouterLink to="/kitab" class="text-muted">Kitab</RouterLink> / {{ book.alt_title ?? book.slug }}
        </div>
        <div dir="rtl" lang="ar" class="font-arabic text-right text-[22px] font-semibold">{{ book.title }}</div>
      </header>

      <main class="mx-auto flex w-full max-w-4xl flex-col gap-5 p-4 pb-28 sm:p-6 sm:pb-28">
        <p v-if="notice" class="rounded-lg px-4 py-2 text-sm" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
          {{ notice }}
        </p>

        <form id="form-kitab" class="flex flex-col gap-5 rounded-box border border-base-300 bg-base-100 p-4 sm:p-6" @submit.prevent="save">
          <h2 class="text-lg font-bold">Data kitab</h2>

          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-bold">Judul Arab</span>
            <input v-model="form.title" required maxlength="500" dir="rtl" lang="ar" class="input h-12 w-full border-base-300 font-arabic text-xl" />
            <span class="text-muted text-sm">Tulis persis seperti di sumbernya.</span>
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-bold">Transliterasi judul</span>
            <input
              :value="form.alt_title ?? ''"
              maxlength="500"
              class="input h-11 w-full border-base-300"
              @input="form.alt_title = ($event.target as HTMLInputElement).value"
            />
            <span class="text-muted text-sm">Aturan transliterasi rijaal. Slug <code>{{ book.slug }}</code> tidak bisa diubah (dipakai nama folder).</span>
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-bold">Penulis</span>
            <input
              :value="form.author ?? ''"
              maxlength="200"
              dir="auto"
              class="input h-11 w-full border-base-300"
              @input="form.author = ($event.target as HTMLInputElement).value"
            />
          </label>

          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1.5 text-sm font-bold">Jenis</legend>
            <div class="flex flex-wrap gap-2">
              <label
                v-for="t in TYPES"
                :key="t"
                class="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-4"
                :class="form.type === t ? 'border-primary bg-base-200 font-bold' : 'border-base-300'"
              >
                <input v-model="form.type" type="radio" name="type" :value="t" class="radio radio-sm radio-primary" />{{ t }}
              </label>
            </div>
          </fieldset>

          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1.5 text-sm font-bold">Status tabanni</legend>
            <div class="flex flex-wrap gap-2">
              <label
                v-for="s in STATUSES"
                :key="s"
                class="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-4"
                :class="form.tabanni_status === s ? 'border-primary bg-base-200 font-bold' : 'border-base-300'"
              >
                <input v-model="form.tabanni_status" type="radio" name="status" :value="s" class="radio radio-sm radio-primary" />
                {{ STATUS_LABEL[s] }}
              </label>
            </div>
            <span class="text-muted text-sm">Secara bawaan MCP hanya mencari kitab berstatus tabanni.</span>
          </fieldset>

          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1.5 text-sm font-bold">Kategori</legend>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="c in categories"
                :key="c.id"
                type="button"
                class="flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm"
                :class="form.category_ids.includes(c.id) ? 'border-primary bg-primary text-primary-content' : 'border-base-300 bg-base-100'"
                :aria-pressed="form.category_ids.includes(c.id)"
                :title="c.description || undefined"
                @click="toggleCategory(c.id)"
              >
                <Check v-if="form.category_ids.includes(c.id)" :size="14" aria-hidden="true" />{{ c.name }}
              </button>
            </div>
            <RouterLink to="/kitab?tab=kategori" class="text-sm text-primary">Kelola kategori</RouterLink>
          </fieldset>

          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-bold">Deskripsi</span>
            <textarea v-model="form.description" maxlength="5000" rows="4" dir="auto" class="textarea w-full border-base-300 text-base leading-relaxed" />
          </label>
        </form>

        <section aria-labelledby="judul-edisi" class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4 sm:p-6">
          <div>
            <h2 id="judul-edisi" class="text-lg font-bold">Edisi</h2>
            <p class="text-muted text-sm">Hanya edisi aktif yang dicari MCP dan dikoreksi. Edisi baru masuk lewat <code>sync:data</code>.</p>
          </div>
          <ul class="flex flex-col gap-3">
            <li v-for="e in book.editions" :key="e.id" class="rounded-lg border border-base-300 p-4" :class="e.is_active ? 'bg-base-200' : ''">
              <form v-if="editingEdition === e.id" class="flex flex-wrap items-end gap-3" @submit.prevent="saveEdition(e)">
                <label class="flex flex-[2_1_220px] flex-col gap-1.5">
                  <span class="text-sm font-bold">Nama edisi</span>
                  <input v-model="edName" required maxlength="200" dir="auto" class="input h-11 w-full border-base-300" />
                </label>
                <label class="flex flex-[2_1_180px] flex-col gap-1.5">
                  <span class="text-sm font-bold">Penerbit</span>
                  <input v-model="edPublisher" maxlength="200" dir="auto" class="input h-11 w-full border-base-300" />
                </label>
                <label class="flex flex-[1_1_100px] flex-col gap-1.5">
                  <span class="text-sm font-bold">Tahun</span>
                  <input v-model="edYear" maxlength="20" class="input h-11 w-full border-base-300" />
                </label>
                <div class="flex gap-2">
                  <button type="button" class="btn btn-ghost min-h-11 gap-1" @click="editingEdition = null"><X :size="16" aria-hidden="true" />Batal</button>
                  <button type="submit" class="btn btn-primary min-h-11" :disabled="busy || !edName.trim()">Simpan</button>
                </div>
              </form>
              <div v-else class="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div class="min-w-0 flex-[1_1_220px]">
                  <div class="flex flex-wrap items-center gap-2">
                    <span dir="auto" class="font-bold">{{ e.name }}</span>
                    <span v-if="e.is_active" class="rounded-full px-2.5 py-0.5 text-xs font-bold" style="background: var(--ok-bg); color: var(--ok-text)">aktif</span>
                  </div>
                  <div class="text-muted text-sm">
                    <template v-if="e.publisher"><span dir="auto">{{ e.publisher }}</span> · </template>
                    <template v-if="e.year">{{ e.year }} · </template>
                    {{ e.page_count }} halaman · {{ e.reviewed_count }} dikoreksi
                  </div>
                </div>
                <div class="flex gap-1">
                  <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" @click="startEditEdition(e)">
                    <Pencil :size="16" aria-hidden="true" />Ubah
                  </button>
                  <button v-if="!e.is_active" type="button" class="btn btn-sm min-h-11 border-base-300 bg-base-100" :disabled="busy" @click="askActivate(e)">
                    Jadikan aktif
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </section>
      </main>

      <!-- Bilah simpan selalu terlihat di bawah layar -->
      <div class="sticky bottom-16 z-10 mt-auto md:bottom-0 border-t border-base-300 bg-base-100/95 backdrop-blur">
        <div class="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <span class="text-muted flex min-w-0 flex-1 items-center gap-1.5 text-sm" role="status">
            <LoaderCircle v-if="saveState === 'saving'" :size="14" class="animate-spin" aria-hidden="true" />
            <template v-if="saveState === 'saving'">Menyimpan…</template>
            <span v-else-if="saveState === 'error'" style="color: var(--chip-text)">{{ saveMessage }}</span>
            <template v-else-if="dirty">Ada perubahan yang belum disimpan</template>
            <template v-else-if="saveState === 'saved'">{{ saveMessage }}</template>
          </span>
          <button type="submit" form="form-kitab" class="btn btn-primary min-h-11 px-6 max-sm:flex-1" :disabled="busy || !dirty">Simpan</button>
        </div>
      </div>
    </template>

    <dialog ref="activateDialog" class="modal modal-bottom sm:modal-middle" aria-labelledby="judul-aktif" @close="toActivate = null">
      <div v-if="toActivate" class="modal-box flex flex-col gap-3">
        <h2 id="judul-aktif" class="text-lg font-bold">Jadikan "{{ toActivate.name }}" edisi aktif?</h2>
        <p>
          MCP dan layar koreksi akan langsung memakai edisi ini ({{ toActivate.page_count }} halaman). Edisi aktif sebelumnya tetap tersimpan.
        </p>
        <p v-if="toActivate.page_count === 0" style="color: var(--chip-text)">Edisi ini belum punya halaman, jadi kitab ini tidak akan bisa dicari.</p>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost min-h-11" @click="activateDialog?.close()">Batal</button>
          <button type="button" class="btn btn-primary min-h-11" @click="confirmActivate">Jadikan aktif</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">tutup</button></form>
    </dialog>
  </div>
</template>
