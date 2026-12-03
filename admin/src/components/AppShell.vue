<script setup lang="ts">
import { BookOpen, KeyRound, LogOut, MessageSquare, Moon, PanelLeftClose, PanelLeftOpen, PenLine, Sun } from "lucide-vue-next";
import { useRouter } from "vue-router";
import { api } from "../api";
import { collapsed, dark } from "../prefs";
import { markSignedIn } from "../router";

const router = useRouter();

const nav = [
  { to: "/koreksi", label: "Koreksi", short: "Koreksi", icon: PenLine },
  { to: "/kitab", label: "Kitab", short: "Kitab", icon: BookOpen },
  { to: "/soal-jawab", label: "Soal-jawab", short: "Soal-jawab", icon: MessageSquare },
  { to: "/akses", label: "Akses & token", short: "Akses", icon: KeyRound },
];

async function logout() {
  await api.logout().catch(() => {});
  markSignedIn(false);
  await router.push({ name: "login" });
}
</script>

<template>
  <div class="flex min-h-screen flex-col md:flex-row">
    <!-- HP: bilah atas (logo, mode gelap, keluar) + navigasi bawah -->
    <header class="sticky top-0 z-20 flex h-14 items-center gap-1 bg-neutral px-3 text-neutral-content md:hidden">
      <BookOpen :size="22" class="shrink-0 text-white" aria-hidden="true" />
      <span class="ml-2 font-display text-xl font-semibold text-white">tabanni</span>
      <span class="ml-1.5 text-sm" style="color: var(--side-muted)">admin</span>
      <button
        type="button"
        class="ml-auto flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"
        :aria-label="dark ? 'Mode terang' : 'Mode gelap'"
        @click="dark = !dark"
      >
        <Sun v-if="dark" :size="20" aria-hidden="true" />
        <Moon v-else :size="20" aria-hidden="true" />
      </button>
      <button type="button" class="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10" aria-label="Keluar" @click="logout">
        <LogOut :size="20" aria-hidden="true" />
      </button>
    </header>
    <nav
      aria-label="Menu utama"
      class="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-white/10 bg-neutral pb-[env(safe-area-inset-bottom)] text-neutral-content md:hidden"
    >
      <RouterLink
        v-for="item in nav"
        :key="item.to"
        :to="item.to"
        class="flex min-h-16 flex-col items-center justify-center gap-1 text-xs no-underline"
        :class="$route.path.startsWith(item.to) ? 'font-bold text-white' : ''"
        :style="$route.path.startsWith(item.to) ? 'background: var(--side-active)' : ''"
        :aria-current="$route.path.startsWith(item.to) ? 'page' : undefined"
      >
        <component :is="item.icon" :size="20" aria-hidden="true" />
        {{ item.short }}
      </RouterLink>
    </nav>

    <aside
      class="hidden shrink-0 flex-col gap-5 bg-neutral px-3 py-4 text-neutral-content md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto"
      :class="collapsed ? 'md:w-[76px]' : 'md:w-[260px]'"
      aria-label="Navigasi samping"
    >
      <div class="flex min-h-10 items-center gap-2.5" :class="collapsed ? 'justify-center' : 'px-2'">
        <BookOpen :size="24" class="shrink-0 text-white" aria-hidden="true" />
        <template v-if="!collapsed">
          <span class="font-display text-2xl font-semibold text-white">tabanni</span>
          <span class="text-sm" style="color: var(--side-muted)">admin</span>
        </template>
      </div>

      <nav aria-label="Menu utama" class="flex flex-col gap-1">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          :aria-label="item.label"
          :title="item.label"
          class="flex min-h-11 items-center gap-3 rounded-lg no-underline transition-colors hover:bg-white/10"
          :class="collapsed ? 'justify-center' : 'px-3.5'"
          active-class="font-bold text-white"
          :style="$route.path.startsWith(item.to) ? 'background: var(--side-active)' : ''"
        >
          <component :is="item.icon" :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div class="mt-auto flex flex-col gap-1">
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg text-left transition-colors hover:bg-white/10"
          :class="collapsed ? 'justify-center' : 'px-3.5'"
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
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg text-left transition-colors hover:bg-white/10"
          :class="collapsed ? 'justify-center' : 'px-3.5'"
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
          class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg text-left transition-colors hover:bg-white/10"
          :class="collapsed ? 'justify-center' : 'px-3.5'"
          aria-label="Keluar"
          title="Keluar"
          @click="logout"
        >
          <LogOut :size="18" class="shrink-0" aria-hidden="true" />
          <span v-if="!collapsed">Keluar</span>
        </button>
      </div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col max-md:pb-16">
      <slot />
    </div>
  </div>
</template>
