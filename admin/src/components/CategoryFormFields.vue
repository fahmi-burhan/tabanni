<script setup lang="ts">
import type { Category, CategoryFields } from "../api";

/** Isian kategori, dipakai formulir tambah dan ubah. `fields` adalah objek reaktif milik induk. */
defineProps<{ fields: CategoryFields; parents: Category[] }>();
</script>

<template>
  <label class="flex min-w-[200px] flex-[1_1_200px] flex-col gap-1.5">
    <span class="text-sm font-bold">Nama (bahasa Inggris)</span>
    <input v-model="fields.name" required maxlength="100" class="input h-11 w-full border-base-300" placeholder="mis. economy" />
  </label>
  <label class="flex min-w-[200px] flex-[2_1_300px] flex-col gap-1.5">
    <span class="text-sm font-bold">Deskripsi</span>
    <input v-model="fields.description" maxlength="1000" dir="auto" class="input h-11 w-full border-base-300" />
  </label>
  <label class="flex min-w-[180px] flex-[1_1_180px] flex-col gap-1.5">
    <span class="text-sm font-bold">Di bawah kategori</span>
    <select v-model="fields.parent_id" class="select h-11 w-full border-base-300" :disabled="!parents.length">
      <option :value="null">– (kategori utama)</option>
      <option v-for="p in parents" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
  </label>
  <label class="flex min-w-[180px] flex-[1_1_180px] flex-col gap-1.5">
    <span class="text-sm font-bold">Status soal-jawabnya</span>
    <select
      v-model="fields.answer_status"
      class="select h-11 w-full border-base-300"
      title="Diberikan otomatis ke soal-jawab yang belum ditentukan saat kategori ini dipasang"
    >
      <option :value="null">Ditentukan satu per satu</option>
      <option value="tabanni">Otomatis tabanni</option>
      <option value="not_tabanni">Otomatis bukan tabanni</option>
    </select>
  </label>
</template>
