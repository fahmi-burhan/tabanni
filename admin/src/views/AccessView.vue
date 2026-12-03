<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, Copy, KeyRound, Plus, RefreshCw, ScrollText, TriangleAlert, X } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { api, ApiError, localTime, type AccessLog, type IssuedToken, type LogStatus, type TokenSummary } from "../api";

const tokens = ref<TokenSummary[]>([]);
const defaultQuota = ref(300);
const error = ref("");
const notice = ref("");
const busy = ref(false);
const showRevoked = ref(false);

// Token yang baru dibuat/diganti: satu-satunya saat nilainya bisa dilihat.
const issued = ref<{ name: string; data: IssuedToken } | null>(null);
const copied = ref("");

const creating = ref(false);
const newName = ref("");
const newQuota = ref(300);

const editingQuota = ref<number | null>(null);
const quotaDraft = ref(0);

const confirmDialog = ref<HTMLDialogElement | null>(null);
const pending = ref<{ kind: "revoke" | "rotate"; token: TokenSummary } | null>(null);

const visibleTokens = computed(() => tokens.value.filter((t) => showRevoked.value || t.is_active === 1));
const revokedCount = computed(() => tokens.value.filter((t) => t.is_active !== 1).length);

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

async function loadTokens() {
  try {
    const res = await api.tokens();
    tokens.value = res.tokens;
    defaultQuota.value = res.default_quota;
  } catch (err) {
    error.value = message(err, "Gagal memuat token.");
  }
}

function startCreate() {
  creating.value = true;
  newName.value = "";
  newQuota.value = defaultQuota.value;
}

async function submitCreate() {
  const name = newName.value.trim();
  if (!name) return;
  busy.value = true;
  try {
    issued.value = { name, data: await api.createToken(name, newQuota.value) };
    creating.value = false;
    notice.value = "";
    await loadTokens();
  } catch (err) {
    notice.value = message(err, "Gagal membuat token.");
  } finally {
    busy.value = false;
  }
}

function ask(kind: "revoke" | "rotate", token: TokenSummary) {
  pending.value = { kind, token };
  confirmDialog.value?.showModal();
}

async function confirmAction() {
  const p = pending.value;
  confirmDialog.value?.close();
  if (!p) return;
  busy.value = true;
  try {
    if (p.kind === "revoke") {
      await api.revokeToken(p.token.id);
      notice.value = `Token #${p.token.id} (${p.token.name}) dicabut. URL lamanya tidak bisa dipakai lagi.`;
    } else {
      issued.value = { name: p.token.name, data: await api.rotateToken(p.token.id) };
      notice.value = `Token #${p.token.id} dicabut dan diganti dengan token baru.`;
    }
    await loadTokens();
    await loadLogs();
  } catch (err) {
    notice.value = message(err, "Gagal memproses token.");
  } finally {
    busy.value = false;
    pending.value = null;
  }
}

function editQuota(t: TokenSummary) {
  editingQuota.value = t.id;
  quotaDraft.value = t.daily_quota;
}

async function saveQuota(t: TokenSummary) {
  busy.value = true;
  try {
    await api.setQuota(t.id, Number(quotaDraft.value));
    editingQuota.value = null;
    notice.value = `Kuota ${t.name} menjadi ${quotaDraft.value} panggilan per hari.`;
    await loadTokens();
  } catch (err) {
    notice.value = message(err, "Gagal mengubah kuota.");
  } finally {
    busy.value = false;
  }
}

async function copy(label: string, value: string) {
  try {
    await navigator.clipboard.writeText(value);
    copied.value = label;
    setTimeout(() => (copied.value === label ? (copied.value = "") : null), 2000);
  } catch {
    copied.value = "";
    notice.value = "Gagal menyalin. Pilih teksnya lalu salin manual.";
  }
}

const usagePercent = (t: TokenSummary) => (t.daily_quota === 0 ? 100 : Math.min(100, Math.round((t.calls_today / t.daily_quota) * 100)));

// Log pemakaian
const logs = ref<AccessLog[]>([]);
const logTotal = ref(0);
const logPage = ref(1);
const logPerPage = ref(50);
const logToken = ref<number | "">("");
const logStatus = ref<LogStatus | "empty" | "">("");
const logPages = computed(() => Math.max(Math.ceil(logTotal.value / logPerPage.value), 1));

async function loadLogs() {
  try {
    const res = await api.logs({
      token: logToken.value === "" ? undefined : logToken.value,
      status: logStatus.value === "" ? undefined : logStatus.value,
      page: logPage.value,
    });
    logs.value = res.items;
    logTotal.value = res.total;
    logPerPage.value = res.per_page;
  } catch (err) {
    error.value = message(err, "Gagal memuat log.");
  }
}

watch([logToken, logStatus], () => {
  logPage.value = 1;
  void loadLogs();
});
watch(logPage, () => void loadLogs());

function showLogsFor(t: TokenSummary) {
  logToken.value = t.id;
  document.getElementById("log")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

const LOG_STATUS: Record<LogStatus, { label: string; style: string }> = {
  ok: { label: "berhasil", style: "background: var(--ok-bg); color: var(--ok-text)" },
  error: { label: "galat", style: "background: var(--chip-bg); color: var(--chip-text)" },
  quota_exceeded: { label: "kuota habis", style: "background: var(--color-base-300); color: var(--muted)" },
};

/** Pencarian menampilkan jumlah hasilnya; 0 hasil ditandai seperti galat supaya mudah ditemukan. */
function logChip(l: AccessLog) {
  if (l.status !== "ok" || l.result_count === null) return LOG_STATUS[l.status];
  return { label: `${l.result_count} hasil`, style: LOG_STATUS[l.result_count === 0 ? "error" : "ok"].style };
}

onMounted(() => {
  void loadTokens();
  void loadLogs();
});
</script>

<template>
  <main class="flex flex-col gap-5 p-4 sm:p-6 md:p-8">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Akses &amp; token</h1>
        <p class="text-muted max-w-prose">
          Satu token per orang. Kuota dihitung per hari (UTC) dari jumlah panggilan alat MCP.
        </p>
      </div>
      <button v-if="!creating" type="button" class="btn btn-primary min-h-11 gap-2" @click="startCreate">
        <Plus :size="18" aria-hidden="true" />Buat token
      </button>
    </header>

    <p v-if="error" role="alert" style="color: var(--chip-text)">{{ error }}</p>
    <p v-if="notice" class="rounded-lg px-4 py-2 text-sm" style="background: var(--ok-bg); color: var(--ok-text)" role="status">
      {{ notice }}
    </p>

    <!-- Formulir token baru -->
    <form
      v-if="creating"
      class="flex flex-wrap items-end gap-4 rounded-box border border-base-300 bg-base-100 p-5"
      @submit.prevent="submitCreate"
    >
      <label class="flex min-w-[220px] flex-1 flex-col gap-1.5">
        <span class="text-sm font-bold">Nama pemegang</span>
        <input v-model="newName" required maxlength="100" class="input h-11 w-full border-base-300" placeholder="mis. Ahmad (penguji ChatGPT)" />
      </label>
      <label class="flex w-40 flex-col gap-1.5">
        <span class="text-sm font-bold">Kuota per hari</span>
        <input v-model.number="newQuota" type="number" min="0" max="100000" required class="input h-11 w-full border-base-300" />
      </label>
      <div class="flex gap-2">
        <button type="button" class="btn btn-ghost min-h-11" @click="creating = false">Batal</button>
        <button type="submit" class="btn btn-primary min-h-11" :disabled="busy || !newName.trim()">Buat</button>
      </div>
    </form>

    <!-- Token yang baru dibuat: ditampilkan sekali -->
    <section
      v-if="issued"
      aria-labelledby="token-baru"
      class="flex flex-col gap-4 rounded-box border-2 border-primary bg-base-100 p-5"
    >
      <div class="flex items-start gap-3">
        <TriangleAlert :size="22" class="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <div>
          <h2 id="token-baru" class="text-lg font-bold">Token untuk {{ issued.name }} (#{{ issued.data.id }})</h2>
          <p class="text-muted">Simpan atau kirim sekarang. Setelah kotak ini ditutup, token tidak bisa ditampilkan lagi.</p>
        </div>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-bold">Klien web (Claude, ChatGPT, Gemini), pilih "tanpa autentikasi"</span>
        <div class="flex items-center gap-2">
          <code class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-base-200 px-3 py-2.5 text-sm">{{ issued.data.web_url }}</code>
          <button type="button" class="btn min-h-11 gap-1.5 border-base-300 bg-base-100" @click="copy('web', issued.data.web_url)">
            <Check v-if="copied === 'web'" :size="16" aria-hidden="true" /><Copy v-else :size="16" aria-hidden="true" />
            {{ copied === "web" ? "Tersalin" : "Salin" }}
          </button>
        </div>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-bold">Aplikasi atau CLI: URL {{ issued.data.app_url }} dengan header</span>
        <div class="flex items-center gap-2">
          <code class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-base-200 px-3 py-2.5 text-sm">Authorization: Bearer {{ issued.data.token }}</code>
          <button
            type="button"
            class="btn min-h-11 gap-1.5 border-base-300 bg-base-100"
            @click="copy('bearer', `Authorization: Bearer ${issued.data.token}`)"
          >
            <Check v-if="copied === 'bearer'" :size="16" aria-hidden="true" /><Copy v-else :size="16" aria-hidden="true" />
            {{ copied === "bearer" ? "Tersalin" : "Salin" }}
          </button>
        </div>
      </div>

      <button type="button" class="btn btn-primary min-h-11 self-start" @click="issued = null; copied = ''">Sudah saya simpan</button>
    </section>

    <!-- Daftar token -->
    <section aria-labelledby="daftar-token" class="overflow-hidden rounded-box border border-base-300 bg-base-100">
      <div class="flex flex-wrap items-center gap-3 border-b border-base-300 px-4 py-3">
        <KeyRound :size="18" class="text-muted" aria-hidden="true" />
        <h2 id="daftar-token" class="font-bold">Token</h2>
        <label v-if="revokedCount" class="ml-auto flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input v-model="showRevoked" type="checkbox" class="checkbox checkbox-sm checkbox-primary" />
          Tampilkan yang dicabut ({{ revokedCount }})
        </label>
      </div>

      <p v-if="!visibleTokens.length" class="text-muted px-4 py-8 text-center">Belum ada token aktif. Klik "Buat token".</p>
      <ul v-if="visibleTokens.length" class="divide-y divide-base-300 md:hidden">
        <li v-for="t in visibleTokens" :key="t.id" class="flex flex-col gap-2.5 px-4 py-4" :class="t.is_active === 1 ? '' : 'opacity-60'">
          <div>
            <div class="font-bold">{{ t.name }}</div>
            <div class="text-muted text-sm">
              #{{ t.id }} · dibuat {{ localTime(t.created_at) }}
              <template v-if="t.revoked_at"><br />dicabut {{ localTime(t.revoked_at) }}</template>
            </div>
          </div>
          <form v-if="editingQuota === t.id" class="flex items-center gap-2" @submit.prevent="saveQuota(t)">
            <label :for="`kuota-m-${t.id}`" class="text-sm">Kuota/hari</label>
            <input :id="`kuota-m-${t.id}`" v-model.number="quotaDraft" type="number" min="0" max="100000" class="input h-11 w-24 border-base-300" />
            <button type="submit" class="btn btn-primary min-h-11" :disabled="busy">Simpan</button>
            <button type="button" class="btn btn-ghost min-h-11 w-11 p-0" aria-label="Batal ubah kuota" @click="editingQuota = null">
              <X :size="16" aria-hidden="true" />
            </button>
          </form>
          <div v-else>
            <div class="flex items-center gap-2 text-sm">
              <span>Hari ini <span class="tabular-nums font-bold">{{ t.calls_today }} / {{ t.daily_quota }}</span></span>
              <span class="text-muted">· total {{ t.calls_total }}</span>
            </div>
            <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-base-300" aria-hidden="true">
              <div class="h-1.5" :class="usagePercent(t) >= 90 ? 'bg-warning' : 'bg-primary'" :style="{ width: `${usagePercent(t)}%` }" />
            </div>
            <div class="text-muted mt-1.5 text-sm">Terakhir dipakai {{ localTime(t.last_used_at) }}</div>
          </div>
          <div class="flex flex-wrap gap-1">
            <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" @click="showLogsFor(t)">
              <ScrollText :size="16" aria-hidden="true" />Log
            </button>
            <template v-if="t.is_active === 1">
              <button type="button" class="btn btn-ghost btn-sm min-h-11" @click="editQuota(t)">Ubah kuota</button>
              <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" :disabled="busy" @click="ask('rotate', t)">
                <RefreshCw :size="16" aria-hidden="true" />Ganti
              </button>
              <button type="button" class="btn btn-ghost btn-sm min-h-11" style="color: var(--chip-text)" :disabled="busy" @click="ask('revoke', t)">
                Cabut
              </button>
            </template>
          </div>
        </li>
      </ul>
      <div v-if="visibleTokens.length" class="overflow-x-auto max-md:hidden">
        <table class="table">
          <thead>
            <tr class="text-muted">
              <th>Pemegang</th>
              <th>Hari ini</th>
              <th>Total</th>
              <th>Terakhir dipakai</th>
              <th><span class="sr-only">Aksi</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in visibleTokens" :key="t.id" :class="t.is_active === 1 ? '' : 'opacity-60'">
              <td class="min-w-[240px]">
                <div class="font-bold">{{ t.name }}</div>
                <div class="text-muted text-sm">
                  #{{ t.id }} · dibuat {{ localTime(t.created_at) }}
                  <template v-if="t.revoked_at"> · dicabut {{ localTime(t.revoked_at) }}</template>
                </div>
              </td>
              <td class="min-w-[200px]">
                <form v-if="editingQuota === t.id" class="flex items-center gap-1.5" @submit.prevent="saveQuota(t)">
                  <label :for="`kuota-${t.id}`" class="sr-only">Kuota per hari</label>
                  <input
                    :id="`kuota-${t.id}`"
                    v-model.number="quotaDraft"
                    type="number"
                    min="0"
                    max="100000"
                    class="input input-sm h-9 w-24 border-base-300"
                  />
                  <button type="submit" class="btn btn-primary btn-sm h-9" :disabled="busy">Simpan</button>
                  <button type="button" class="btn btn-ghost btn-sm h-9 w-9 p-0" aria-label="Batal ubah kuota" @click="editingQuota = null">
                    <X :size="16" aria-hidden="true" />
                  </button>
                </form>
                <template v-else>
                  <div class="flex items-center gap-2 text-sm">
                    <span class="tabular-nums">{{ t.calls_today }} / {{ t.daily_quota }}</span>
                    <button
                      v-if="t.is_active === 1"
                      type="button"
                      class="link link-primary text-sm"
                      :aria-label="`Ubah kuota ${t.name}`"
                      @click="editQuota(t)"
                    >
                      ubah
                    </button>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-base-300" aria-hidden="true">
                    <div
                      class="h-1.5"
                      :class="usagePercent(t) >= 90 ? 'bg-warning' : 'bg-primary'"
                      :style="{ width: `${usagePercent(t)}%` }"
                    />
                  </div>
                </template>
              </td>
              <td class="tabular-nums">{{ t.calls_total }}</td>
              <td class="whitespace-nowrap text-sm">{{ localTime(t.last_used_at) }}</td>
              <td>
                <div class="flex justify-end gap-1">
                  <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" @click="showLogsFor(t)">
                    <ScrollText :size="16" aria-hidden="true" />Log
                  </button>
                  <template v-if="t.is_active === 1">
                    <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1.5" :disabled="busy" @click="ask('rotate', t)">
                      <RefreshCw :size="16" aria-hidden="true" />Ganti
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm min-h-11"
                      style="color: var(--chip-text)"
                      :disabled="busy"
                      @click="ask('revoke', t)"
                    >
                      Cabut
                    </button>
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Log pemakaian -->
    <section id="log" aria-labelledby="judul-log" class="scroll-mt-4 overflow-hidden rounded-box border border-base-300 bg-base-100">
      <div class="flex flex-wrap items-center gap-3 border-b border-base-300 px-4 py-3">
        <ScrollText :size="18" class="text-muted" aria-hidden="true" />
        <h2 id="judul-log" class="font-bold">Log pemakaian</h2>
        <span class="text-muted text-sm">{{ logTotal }} panggilan</span>
        <div class="flex w-full flex-wrap gap-2 md:ml-auto md:w-auto">
          <label class="flex flex-[1_1_160px] items-center gap-2 text-sm md:flex-none">
            <span class="text-muted">Pemegang</span>
            <select v-model="logToken" class="select select-sm h-11 min-h-11 w-full border-base-300 md:w-48">
              <option value="">Semua</option>
              <option v-for="t in tokens" :key="t.id" :value="t.id">#{{ t.id }} {{ t.name }}</option>
            </select>
          </label>
          <label class="flex flex-[1_1_140px] items-center gap-2 text-sm md:flex-none">
            <span class="text-muted">Hasil</span>
            <select v-model="logStatus" class="select select-sm h-11 min-h-11 w-full border-base-300 md:w-36">
              <option value="">Semua</option>
              <option v-for="(v, k) in LOG_STATUS" :key="k" :value="k">{{ v.label }}</option>
              <option value="empty">0 hasil</option>
            </select>
          </label>
        </div>
      </div>

      <p v-if="!logs.length" class="text-muted px-4 py-8 text-center">Belum ada panggilan.</p>
      <ul v-if="logs.length" class="divide-y divide-base-300 md:hidden">
        <li v-for="l in logs" :key="l.id" class="flex flex-col gap-1 px-4 py-3">
          <div class="flex items-center justify-between gap-2">
            <code class="text-sm font-bold">{{ l.tool }}</code>
            <span class="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold" :style="logChip(l).style">
              {{ logChip(l).label }}
            </span>
          </div>
          <div class="text-muted text-sm">{{ l.token_name }} · {{ localTime(l.created_at) }}</div>
          <code v-if="l.args" dir="ltr" class="block truncate text-sm" :title="l.args">{{ l.args }}</code>
        </li>
      </ul>
      <div v-if="logs.length" class="overflow-x-auto max-md:hidden">
        <table class="table">
          <thead>
            <tr class="text-muted">
              <th>Waktu</th>
              <th>Pemegang</th>
              <th>Alat</th>
              <th>Parameter</th>
              <th>Hasil</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in logs" :key="l.id">
              <td class="whitespace-nowrap text-sm">{{ localTime(l.created_at) }}</td>
              <td class="whitespace-nowrap">{{ l.token_name }}</td>
              <td><code class="text-sm">{{ l.tool }}</code></td>
              <td class="max-w-[420px]">
                <code v-if="l.args" dir="ltr" class="block truncate text-sm" :title="l.args">{{ l.args }}</code>
                <span v-else class="text-muted">–</span>
              </td>
              <td>
                <span class="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold" :style="logChip(l).style">
                  {{ logChip(l).label }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <nav v-if="logPages > 1" aria-label="Halaman log" class="flex items-center justify-between gap-3 border-t border-base-300 px-4 py-2">
        <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1" :disabled="logPage <= 1" @click="logPage--">
          <ChevronLeft :size="16" aria-hidden="true" />Lebih baru
        </button>
        <span class="text-muted text-sm">Halaman {{ logPage }} dari {{ logPages }}</span>
        <button type="button" class="btn btn-ghost btn-sm min-h-11 gap-1" :disabled="logPage >= logPages" @click="logPage++">
          Lebih lama<ChevronRight :size="16" aria-hidden="true" />
        </button>
      </nav>
    </section>

    <!-- Konfirmasi cabut/ganti -->
    <dialog ref="confirmDialog" class="modal modal-bottom sm:modal-middle" aria-labelledby="judul-konfirmasi" @close="pending = null">
      <div v-if="pending" class="modal-box flex flex-col gap-3">
        <h2 id="judul-konfirmasi" class="text-lg font-bold">
          {{ pending.kind === "revoke" ? "Cabut" : "Ganti" }} token {{ pending.token.name }}?
        </h2>
        <p v-if="pending.kind === 'revoke'">
          URL dan header lama langsung berhenti bekerja. Tindakan ini tidak bisa dibatalkan; bila perlu, buat token baru.
        </p>
        <p v-else>
          Token lama langsung dicabut dan diganti token baru dengan nama dan kuota yang sama. Pemegangnya harus memasang URL baru.
        </p>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost min-h-11" @click="confirmDialog?.close()">Batal</button>
          <button
            type="button"
            class="btn min-h-11"
            :class="pending.kind === 'revoke' ? 'btn-error' : 'btn-primary'"
            @click="confirmAction"
          >
            {{ pending.kind === "revoke" ? "Cabut token" : "Ganti token" }}
          </button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">tutup</button></form>
    </dialog>
  </main>
</template>
