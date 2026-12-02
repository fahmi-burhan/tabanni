<script setup lang="ts">
import { BookOpen, KeyRound, LogOut, MessageSquare, Moon, PanelLeftClose, PanelLeftOpen, PenLine, Sun } from "lucide-vue-next";
import { useRouter } from "vue-router";
import { api } from "../api";
import { collapsed, dark } from "../prefs";
import { markSignedIn } from "../router";

const router = useRouter();

const nav = [
  { to: "/koreksi", label: "Koreksi", icon: PenLine },
  { to: "/kitab", label: "Kitab", icon: BookOpen },
  { to: "/soal-jawab", label: "Soal-jawab", icon: MessageSquare },
  { to: "/akses", label: "Akses & token", icon: KeyRound },
];

async function logout() {
  await api.logout().catch(() => {});
  markSignedIn(false);
  await router.push({ name: "login" });
}
</script>

<template>
  <div class="flex min-h-screen flex-wrap md:flex-nowrap">
    <aside
      class="flex shrink-0 flex-col gap-5 bg-neutral px-3 py-4 text-neutral-content max-md:w-full max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-2"
      :class="collapsed ? 'md:w-[76px]' : 'md:w-[260px]'"
      aria-label="Navigasi samping"
    >
      <div class="flex min-h-10 items-center gap-2.5 px-2">
        <BookOpen :size="24" class="shrink-0 text-white" aria-hidden="true" />
        <template v-if="!collapsed">
          <span class="font-display text-2xl font-semibold text-white">tabanni</span>
          <span class="text-sm" style="color: var(--side-muted)">admin</span>
        </template>
      </div>

      <nav aria-label="Menu utama" class="flex flex-col gap-1 max-md:flex-row max-md:flex-wrap">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          :aria-label="item.label"
          :title="item.label"
          class="flex min-h-11 items-center gap-3 rounded-lg px-3.5 no-underline transition-colors hover:bg-white/10"
          active-class="font-bold text-white"
          :style="$route.path.startsWith(item.to) ? 'background: var(--side-active)' : ''"
        >
          <component :is="item.icon" :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div class="mt-auto flex flex-col gap-1 max-md:mt-0 max-md:ml-auto max-md:flex-row">
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3.5 text-left transition-colors hover:bg-white/10"
          :aria-label="dark ? 'Mode terang' : 'Mode gelap'"
          :title="dark ? 'Mode terang' : 'Mode gelap'"
          @click="dark = !dark"
        >
          <Sun v-if="dark" :size="18" class="shrink-0" aria-hidden="true" />
          <Moon v-else :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">{{ dark ? "Mode terang" : "Mode gelap" }}</span>
        </button>
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3.5 text-left transition-colors hover:bg-white/10 max-md:hidden"
          :aria-label="collapsed ? 'Lebarkan menu' : 'Perkecil menu'"
          :title="collapsed ? 'Lebarkan menu' : 'Perkecil menu'"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
        >
          <PanelLeftOpen v-if="collapsed" :size="18" class="shrink-0" aria-hidden="true" />
          <PanelLeftClose v-else :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">Perkecil menu</span>
        </button>
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3.5 text-left transition-colors hover:bg-white/10"
          aria-label="Keluar"
          title="Keluar"
          @click="logout"
        >
          <LogOut :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">Keluar</span>
        </button>
      </div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <slot />
    </div>
  </div>
</template>
