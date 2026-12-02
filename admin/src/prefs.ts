/** Preferensi tampilan yang disimpan di browser: tema gelap dan sidebar ringkas. */
import { ref, watch } from "vue";

const THEME_KEY = "tabanni-theme";
const SIDEBAR_KEY = "tabanni-sidebar-collapsed";

export const dark = ref(localStorage.getItem(THEME_KEY) === "tabanni-gelap");
export const collapsed = ref(localStorage.getItem(SIDEBAR_KEY) === "1");

watch(
  dark,
  (isDark) => {
    const theme = isDark ? "tabanni-gelap" : "tabanni";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  },
  { immediate: true },
);

watch(collapsed, (isCollapsed) => localStorage.setItem(SIDEBAR_KEY, isCollapsed ? "1" : "0"));
