import { createRouter, createWebHistory } from "vue-router";
import { api, setUnauthorizedHandler } from "./api";
import AccessView from "./views/AccessView.vue";
import AnswersView from "./views/AnswersView.vue";
import BooksView from "./views/BooksView.vue";
import BookEditView from "./views/BookEditView.vue";
import CatalogView from "./views/CatalogView.vue";
import CorrectionView from "./views/CorrectionView.vue";
import LoginView from "./views/LoginView.vue";
import PageListView from "./views/PageListView.vue";

export const router = createRouter({
  history: createWebHistory("/admin/"),
  routes: [
    { path: "/masuk", name: "login", component: LoginView, meta: { public: true, title: "Masuk" } },
    { path: "/", redirect: "/koreksi" },
    { path: "/koreksi", name: "books", component: BooksView, meta: { title: "Koreksi" } },
    {
      path: "/koreksi/:slug",
      name: "pages",
      component: PageListView,
      props: (route) => ({ slug: String(route.params.slug) }),
      meta: { title: "Daftar halaman" },
    },
    {
      path: "/koreksi/:slug/:pdf(\\d+)",
      name: "correction",
      component: CorrectionView,
      props: (route) => ({ slug: String(route.params.slug), pdf: Number(route.params.pdf) }),
      meta: { title: "Koreksi halaman" },
    },
    { path: "/kitab", name: "catalog", component: CatalogView, meta: { title: "Kitab" } },
    {
      path: "/kitab/:slug",
      name: "book-edit",
      component: BookEditView,
      props: (route) => ({ slug: String(route.params.slug) }),
      meta: { title: "Ubah kitab" },
    },
    { path: "/soal-jawab", name: "answers", component: AnswersView, meta: { title: "Soal-jawab" } },
    { path: "/akses", name: "access", component: AccessView, meta: { title: "Akses & token" } },
    { path: "/:rest(.*)*", redirect: "/koreksi" },
  ],
});

let signedIn: boolean | null = null;
export const markSignedIn = (value: boolean) => {
  signedIn = value;
};

setUnauthorizedHandler(() => {
  signedIn = false;
  if (router.currentRoute.value.name !== "login") {
    void router.push({ name: "login", query: { lanjut: router.currentRoute.value.fullPath } });
  }
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;
  if (signedIn === null) {
    try {
      await api.me();
      signedIn = true;
    } catch {
      signedIn = false;
    }
  }
  return signedIn ? true : { name: "login", query: { lanjut: to.fullPath } };
});

router.afterEach((to) => {
  document.title = `${(to.meta.title as string | undefined) ?? "Admin"} · tabanni`;
});
