/** Pemanggil API admin. Sesi memakai cookie HttpOnly, jadi tidak ada token di JavaScript. */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/admin/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") onUnauthorized();
    throw new ApiError(data.error ?? `Kesalahan (HTTP ${res.status})`, res.status);
  }
  return data as T;
}

export interface Book {
  slug: string;
  title: string;
  alt_title: string | null;
  type: string;
  tabanni_status: string;
  edition: string;
  page_count: number;
  reviewed_count: number;
  first_unreviewed_pdf: number | null;
  author: string | null;
  categories: string[];
}

export type BookType = "kitab" | "nashrah";

export interface Category {
  id: number;
  name: string;
  description: string;
  parent_id: number | null;
  /** Status yang otomatis diberikan ke soal-jawab yang belum ditentukan saat kategori dipasang. */
  answer_status: TabanniStatus | null;
  book_count: number;
  answer_count: number;
  /** Usulan yang menunggu keputusan admin. */
  suggestion_count: number;
}

export type CategoryFields = Pick<Category, "name" | "description" | "parent_id" | "answer_status">;

export interface Edition {
  id: number;
  name: string;
  publisher: string | null;
  year: string | null;
  pdf_file: string | null;
  is_active: number;
  page_count: number;
  reviewed_count: number;
}

export interface BookFields {
  type: BookType;
  tabanni_status: TabanniStatus;
  title: string;
  alt_title: string | null;
  author: string | null;
  description: string;
  category_ids: number[];
}

export interface BookDetail extends BookFields {
  id: number;
  slug: string;
  updated_at: string;
  editions: Edition[];
}

export interface Page {
  book: { slug: string; title: string; alt_title: string | null };
  pdf_page: number;
  printed_page: string | null;
  page_count: number;
  reviewed_count: number;
  review_status: "reviewed" | "unreviewed";
  reviewed_at: string | null;
  text: string;
  previous_pdf: number | null;
  next_pdf: number | null;
  next_unreviewed_pdf: number | null;
}

export type TabanniStatus = "tabanni" | "not_tabanni" | "undetermined";

export type SourceSection = "political" | "jurisprudence" | "ideological" | "general" | "other";

export const SECTION_LABEL: Record<SourceSection, string> = {
  political: "soal politik",
  jurisprudence: "soal fikih",
  ideological: "soal pemikiran",
  general: "soal-jawab umum",
  other: "lainnya",
};

export interface AnswerRow {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_section: SourceSection | null;
  categories: string[];
  suggestions: string[];
  source_url: string;
  snippet: string | null;
}

export interface AnswerList {
  items: AnswerRow[];
  total: number;
  page: number;
  per_page: number;
  counts: Record<TabanniStatus, number>;
  years: { year: string | null; count: number }[];
  sections: { section: SourceSection | null; count: number }[];
  last_check: { checked_at: string; added: number; failed: number; error: string | null } | null;
}

export interface Answer extends Omit<AnswerRow, "snippet" | "suggestions"> {
  pdf_url: string | null;
  question: string | null;
  answer: string | null;
  text: string;
}

export interface AnswerFilter {
  status?: TabanniStatus;
  year?: string;
  q?: string;
  category?: string;
  section?: string;
  suggested?: string;
  page?: number;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export interface TokenSummary {
  id: number;
  name: string;
  daily_quota: number;
  is_active: number;
  created_at: string;
  revoked_at: string | null;
  calls_today: number;
  calls_total: number;
  last_used_at: string | null;
}

export interface IssuedToken {
  id: number;
  token: string;
  web_url: string;
  app_url: string;
}

export type LogStatus = "ok" | "error" | "quota_exceeded";

export interface AccessLog {
  id: number;
  token_id: number;
  token_name: string;
  tool: string;
  args: string | null;
  status: LogStatus;
  result_count: number | null;
  created_at: string;
}

export interface PageListItem {
  pdf_page: number;
  printed_page: string | null;
  review_status: "reviewed" | "unreviewed";
  reviewed_at: string | null;
  chapter: string | null;
  preview: string;
}

export interface PageList {
  book: { slug: string; title: string; alt_title: string | null };
  page_count: number;
  reviewed_count: number;
  pages: PageListItem[];
}

export const api = {
  me: () => request<{ username: string }>("GET", "/me"),
  login: (username: string, password: string) => request<{ ok: true }>("POST", "/login", { username, password }),
  logout: () => request<{ ok: true }>("POST", "/logout"),
  books: () => request<Book[]>("GET", "/books"),
  pages: (slug: string) => request<PageList>("GET", `/books/${slug}/pages`),
  page: (slug: string, pdf: number) => request<Page>("GET", `/books/${slug}/pages/${pdf}`),
  findPrinted: (slug: string, printed: string) =>
    request<{ pdf_page: number }>("GET", `/books/${slug}/find?printed=${encodeURIComponent(printed)}`),
  savePage: (slug: string, pdf: number, text: string, review_status?: "reviewed" | "unreviewed") =>
    request<Page>("PUT", `/books/${slug}/pages/${pdf}`, { text, review_status }),
  book: (slug: string) => request<BookDetail>("GET", `/books/${slug}`),
  updateBook: (slug: string, data: BookFields) => request<BookDetail>("PUT", `/books/${slug}`, data),
  categories: () => request<Category[]>("GET", "/categories"),
  createCategory: (data: CategoryFields) => request<{ id: number }>("POST", "/categories", data),
  updateCategory: (id: number, data: CategoryFields) => request<{ id: number }>("PUT", `/categories/${id}`, data),
  deleteCategory: (id: number) => request<{ ok: true }>("DELETE", `/categories/${id}`),
  updateEdition: (id: number, data: { name: string; publisher: string | null; year: string | null }) =>
    request<BookDetail>("PUT", `/editions/${id}`, data),
  activateEdition: (id: number) => request<BookDetail>("POST", `/editions/${id}/activate`),
  tokens: () => request<{ tokens: TokenSummary[]; base_url: string; default_quota: number }>("GET", "/tokens"),
  createToken: (name: string, daily_quota: number) => request<IssuedToken>("POST", "/tokens", { name, daily_quota }),
  rotateToken: (id: number) => request<IssuedToken>("POST", `/tokens/${id}/rotate`),
  revokeToken: (id: number) => request<{ ok: true }>("POST", `/tokens/${id}/revoke`),
  setQuota: (id: number, daily_quota: number) => request<{ ok: true }>("PUT", `/tokens/${id}/quota`, { daily_quota }),
  logs: (f: { token?: number; status?: LogStatus | "empty"; page?: number }) =>
    request<{ items: AccessLog[]; total: number; page: number; per_page: number }>("GET", `/logs${qs({ ...f })}`),
  answers: (f: AnswerFilter) => request<AnswerList>("GET", `/answers${qs({ ...f })}`),
  answer: (id: number) => request<Answer>("GET", `/answers/${id}`),
  decideSuggestions: (categoryId: number, action: "approve" | "reject", ids?: number[]) =>
    request<{ changed: number }>("PUT", "/answers/suggestions", { category_id: categoryId, action, ids }),
  changeAnswerCategories: (ids: number[], add: number[], remove: number[]) =>
    request<{ changed: number }>("PUT", "/answers/categories", { ids, add, remove }),
  setAnswerStatus: (ids: number[], status: TabanniStatus) =>
    request<{ changed: number }>("PUT", "/answers/status", { ids, status }),
};

/** Waktu SQLite (UTC, "YYYY-MM-DD HH:MM:SS") ke waktu lokal. */
export const localTime = (utc: string | null) =>
  utc
    ? new Date(`${utc.replace(" ", "T")}Z`).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
    : "–";

export const STATUS_LABEL: Record<TabanniStatus, string> = {
  tabanni: "tabanni",
  not_tabanni: "bukan tabanni",
  undetermined: "belum ditentukan",
};

export const imageUrl = (slug: string, pdf: number) => `/admin/images/${slug}/${String(pdf).padStart(4, "0")}.png`;
