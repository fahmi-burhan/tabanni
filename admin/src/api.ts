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

export interface AnswerRow {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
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
}

export interface Answer extends Omit<AnswerRow, "snippet"> {
  pdf_url: string | null;
  question: string | null;
  answer: string | null;
  text: string;
}

export interface AnswerFilter {
  status?: TabanniStatus;
  year?: string;
  q?: string;
  page?: number;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export const api = {
  me: () => request<{ username: string }>("GET", "/me"),
  login: (username: string, password: string) => request<{ ok: true }>("POST", "/login", { username, password }),
  logout: () => request<{ ok: true }>("POST", "/logout"),
  books: () => request<Book[]>("GET", "/books"),
  page: (slug: string, pdf: number) => request<Page>("GET", `/books/${slug}/pages/${pdf}`),
  findPrinted: (slug: string, printed: string) =>
    request<{ pdf_page: number }>("GET", `/books/${slug}/find?printed=${encodeURIComponent(printed)}`),
  savePage: (slug: string, pdf: number, text: string, review_status?: "reviewed" | "unreviewed") =>
    request<Page>("PUT", `/books/${slug}/pages/${pdf}`, { text, review_status }),
  answers: (f: AnswerFilter) => request<AnswerList>("GET", `/answers${qs({ ...f })}`),
  answer: (id: number) => request<Answer>("GET", `/answers/${id}`),
  setAnswerStatus: (ids: number[], status: TabanniStatus) =>
    request<{ changed: number }>("PUT", "/answers/status", { ids, status }),
};

export const STATUS_LABEL: Record<TabanniStatus, string> = {
  tabanni: "tabanni",
  not_tabanni: "bukan tabanni",
  undetermined: "belum ditentukan",
};

export const imageUrl = (slug: string, pdf: number) => `/admin/images/${slug}/${String(pdf).padStart(4, "0")}.png`;
