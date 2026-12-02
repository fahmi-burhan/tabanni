<script setup lang="ts">
import { BookOpen } from "lucide-vue-next";
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, ApiError } from "../api";
import { markSignedIn } from "../router";

const router = useRouter();
const route = useRoute();
const username = ref("admin");
const password = ref("");
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    await api.login(username.value, password.value);
    markSignedIn(true);
    const next = typeof route.query.lanjut === "string" && route.query.lanjut.startsWith("/") ? route.query.lanjut : "/koreksi";
    await router.replace(next);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Tidak bisa menghubungi server.";
    password.value = "";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center bg-base-200 p-6">
    <form class="w-full max-w-sm rounded-box border border-base-300 bg-base-100 p-8" @submit.prevent="submit">
      <div class="mb-6 flex items-center gap-2.5 text-primary">
        <BookOpen :size="26" aria-hidden="true" />
        <span class="font-display text-3xl font-semibold">tabanni</span>
        <span class="text-muted text-sm">admin</span>
      </div>
      <h1 class="mb-5 text-xl font-bold">Masuk</h1>

      <label class="mb-1 block text-sm font-bold" for="username">Username</label>
      <input id="username" v-model="username" class="input mb-4 w-full" autocomplete="username" required />

      <label class="mb-1 block text-sm font-bold" for="password">Password</label>
      <input
        id="password"
        v-model="password"
        class="input mb-2 w-full"
        type="password"
        autocomplete="current-password"
        required
        :aria-invalid="error ? 'true' : 'false'"
        aria-describedby="login-error"
      />
      <p id="login-error" class="mb-4 min-h-6 text-sm" style="color: var(--chip-text)" role="alert">{{ error }}</p>

      <button type="submit" class="btn btn-primary min-h-11 w-full" :disabled="busy">
        {{ busy ? "Memeriksa…" : "Masuk" }}
      </button>
    </form>
  </main>
</template>
