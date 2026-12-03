<script setup lang="ts">
import { BookOpen, Pencil, Plus, Tags, Trash2, X } from "lucide-vue-next";
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import { api, ApiError, STATUS_LABEL, type Book, type Category, type CategoryFields, type TabanniStatus } from "../api";
import CategoryFormFields from "../components/CategoryFormFields.vue";
import { statusChipStyle } from "../ui";

const route = useRoute();
const tab = computed(() => (route.query.tab === "kategori" ? "kategori" : "kitab"));

const books = ref<Book[]>([]);
const categories = ref<Category[]>([]);
const error = ref("");
const notice = ref("");
const busy = ref(false);

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

async function load() {
  try {
    [books.value, categories.value] = await Promise.all([api.books(), api.categories()]);
  } catch (err) {
    error.value = message(err, "Gagal memuat data.");
  }
}
onMounted(load);

// Kategori: tambah, ubah di tempat, hapus dengan konfirmasi.
const emptyFields = (): CategoryFields => ({ name: "", description: "", parent_id: null, answer_status: null });
const created = reactive(emptyFields());
const editingId = ref<number | null>(null);
const edited = reactive(emptyFields());
/** Induk yang boleh dipilih: kategori tingkat atas selain dirinya sendiri. */
const parentsFor = (id: number | null) => categories.value.filter((c) => c.parent_id === null && c.id !== id);
const hasChildren = (id: number) => categories.value.some((c) => c.parent_id === id);
const trimmed = (f: CategoryFields): CategoryFields => ({ ...f, name: f.name.trim(), description: f.description.trim() });
const deleteDialog = ref<HTMLDialogElement | null>(null);
const toDelete = ref<Category | null>(null);

async function run(action: () => Promise<unknown>, done: string) {
  busy.value = true;
  notice.value = "";
  try {
    await action();
    notice.value = done;
    await load();
    return true;
  } catch (err) {
    notice.value = message(err, "Gagal menyimpan.");
    return false;
  } finally {
    busy.value = false;
  }
}

async function addCategory() {
  const data = trimmed(created);
  if (!data.name) return;
  if (await run(() => api.createCategory(data), `Kategori "${data.name}" ditambahkan.`)) Object.assign(created, emptyFields());
}

function startEdit(c: Category) {
  editingId.value = c.id;
  Object.assign(edited, {
    name: c.name,
    description: c.description,
    parent_id: c.parent_id,
    answer_status: c.answer_status,
  });
}

async function saveEdit(c: Category) {
  const data = trimmed(edited);
  if (!data.name) return;
  if (await run(() => api.updateCategory(c.id, data), `Kategori "${data.name}" disimpan.`)) editingId.value = null;
}

function askDelete(c: Category) {
  toDelete.value = c;
  deleteDialog.value?.showModal();
}

async function confirmDelete() {
  const c = toDelete.value;
  deleteDialog.value?.close();
  if (c) await run(() => api.deleteCategory(c.id), `Kategori "${c.name}" dihapus.`);
}
</script>

<template>
  <main class="flex flex-col gap-5 p-4 sm:p-6 md:p-8">
    <header class="flex flex-col gap-3">
      <div>
        <h1 class="text-2xl font-bold">Kitab</h1>
        <p class="text-muted max-w-prose">
          Ubah data kitab dan kategorinya. Kitab dan edisi baru masuk lewat <code>npm run sync:data</code> dari laptop.
        </p>
      </div>
      <div role="tablist" aria-label="Bagian" class="flex self-start overflow-hidden rounded-lg border border-base-300">
        <RouterLink
          v-for="t in [
            { key: 'kitab', label: 'Kitab', icon: BookOpen, count: books.length },
            { key: 'kategori', label: 'Kategori', icon: Tags, count: categories.length },
          ]"
          :key="t.key"
          role="tab"
          :aria-selected="tab === t.key"
          :to="t.key === 'kitab' ? '/kitab' : '/kitab?tab=kategori'"
          replace
          class="flex min-h-11 items-center gap-2 border-r border-base-300 px-4 text-sm no-underline last:border-r-0"
          :class="tab === t.key ? 'bg-primary font-bold text-primary-content' : 'bg-base-100 text-base-content hover:bg-base-200'"
        >
          <component :is="t.icon" :size="16" aria-hidden="true" />{{ t.label }}
          <span class="tabular-nums opacity-80">{{ t.count }}</span>
        </RouterLink>
      </div>
    </header>

    <p v-if="error" role="alert" style="color: var(--chip-text)">{{ error }}</p>
    <p v-if="notice" class="rounded-lg px-4 py-2 text-sm" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
      {{ notice }}
    </p>

    <!-- Daftar kitab -->
    <ul v-if="tab === 'kitab'" class="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr))]">
      <li v-for="b in books" :key="b.slug" class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
        <div class="flex flex-col gap-1">
          <span class="text-muted text-sm">{{ b.alt_title ?? b.slug }}</span>
          <span dir="rtl" lang="ar" class="font-arabic text-right text-xl font-semibold leading-relaxed">{{ b.title }}</span>
          <span v-if="b.author" dir="auto" class="text-muted text-right text-sm">{{ b.author }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="rounded-full border border-base-300 px-2.5 py-0.5">{{ b.type }}</span>
          <span class="rounded-full px-2.5 py-0.5 font-bold" :style="statusChipStyle(b.tabanni_status)">
            {{ STATUS_LABEL[b.tabanni_status as TabanniStatus] ?? b.tabanni_status }}
          </span>
          <span v-for="c in b.categories" :key="c" class="rounded-full bg-base-200 px-2.5 py-0.5">{{ c }}</span>
          <span v-if="!b.categories.length" class="text-muted">tanpa kategori</span>
        </div>
        <div class="text-muted text-sm">{{ b.edition }} · {{ b.page_count }} halaman · {{ b.reviewed_count }} dikoreksi</div>
        <RouterLink :to="`/kitab/${b.slug}`" class="btn min-h-11 gap-2 self-start border-base-300 bg-base-100 text-primary no-underline max-sm:w-full">
          <Pencil :size="16" aria-hidden="true" />Ubah data
        </RouterLink>
      </li>
    </ul>

    <!-- Kategori -->
    <template v-else>
      <form class="flex flex-wrap items-end gap-3 rounded-box border border-base-300 bg-base-100 p-4 sm:p-5" @submit.prevent="addCategory">
        <CategoryFormFields :fields="created" :parents="parentsFor(null)" />
        <button type="submit" class="btn btn-primary min-h-11 gap-2 max-sm:w-full" :disabled="busy || !created.name.trim()">
          <Plus :size="18" aria-hidden="true" />Tambah
        </button>
      </form>

      <ul class="divide-y divide-base-300 overflow-hidden rounded-box border border-base-300 bg-base-100">
        <li v-if="!categories.length" class="text-muted px-4 py-8 text-center">Belum ada kategori.</li>
        <li v-for="c in categories" :key="c.id" class="px-4 py-3" :class="c.parent_id ? 'pl-9 sm:pl-12' : ''">
          <form v-if="editingId === c.id" class="flex flex-wrap items-end gap-3" @submit.prevent="saveEdit(c)">
            <CategoryFormFields :fields="edited" :parents="hasChildren(c.id) ? [] : parentsFor(c.id)" />
            <div class="flex gap-2">
              <button type="button" class="btn btn-ghost min-h-11 gap-1" @click="editingId = null"><X :size="16" aria-hidden="true" />Batal</button>
              <button type="submit" class="btn btn-primary min-h-11" :disabled="busy || !edited.name.trim()">Simpan</button>
            </div>
          </form>
          <div v-else class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div class="min-w-0 flex-[1_1_220px]">
              <div class="flex flex-wrap items-center gap-2">
                <span :class="c.parent_id ? '' : 'font-bold'">{{ c.name }}</span>
                <span
                  v-if="c.answer_status"
                  class="rounded-full px-2.5 py-0.5 text-xs font-bold"
                  :style="statusChipStyle(c.answer_status)"
                  title="Status yang otomatis diberikan ke soal-jawab di kategori ini"
                >
                  soal-jawab: {{ STATUS_LABEL[c.answer_status] }}
                </span>
              </div>
              <div v-if="c.description" dir="auto" class="text-muted text-sm">{{ c.description }}</div>
            </div>
            <span class="text-muted text-sm">{{ c.book_count }} kitab · {{ c.answer_count }} soal-jawab</span>
            <div class="flex gap-1">
              <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" @click="startEdit(c)">
                <Pencil :size="16" aria-hidden="true" />Ubah
              </button>
              <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" style="color: var(--chip-text)" @click="askDelete(c)">
                <Trash2 :size="16" aria-hidden="true" />Hapus
              </button>
            </div>
          </div>
        </li>
      </ul>
    </template>

    <dialog ref="deleteDialog" class="modal modal-bottom sm:modal-middle" aria-labelledby="judul-hapus" @close="toDelete = null">
      <div v-if="toDelete" class="modal-box flex flex-col gap-3">
        <h2 id="judul-hapus" class="text-lg font-bold">Hapus kategori "{{ toDelete.name }}"?</h2>
        <p>
          <template v-if="toDelete.book_count || toDelete.answer_count">
            {{ toDelete.book_count }} kitab dan {{ toDelete.answer_count }} soal-jawab akan kehilangan kategori ini.
          </template>
          Kitab dan soal-jawabnya sendiri tidak terhapus.
          <template v-if="hasChildren(toDelete.id)">Kategori di bawahnya tetap ada dan menjadi kategori utama.</template>
          <template v-if="toDelete.suggestion_count">{{ toDelete.suggestion_count }} usulan untuk kategori ini ikut terhapus.</template>
        </p>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost min-h-11" @click="deleteDialog?.close()">Batal</button>
          <button type="button" class="btn btn-error min-h-11" @click="confirmDelete">Hapus kategori</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">tutup</button></form>
    </dialog>
  </main>
</template>
