import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type DB } from "../db/connection.ts";
import { importAnswers } from "./import-answers.ts";
import { parseAnswerPage, parseGregorian, parseHijri, parseIndex } from "./parse.ts";
import { getAnswer, searchAnswers, setAnswerStatus } from "./query.ts";
import { keyFromUrl, saveRaw } from "./store.ts";

const URL_A = "https://www.hizb-ut-tahrir.info/ar/index.php/ameer/political-questions/1001.html";
const URL_B = "https://www.hizb-uttahrir.info/ar/index.php/other/2002.html";

const INDEX_HTML = `<div class="itemFullText"><table><tbody>
<tr><td><p>&nbsp;</p><p><strong>جواب سؤال:&nbsp;الكفاح السياسي</strong></p>
<p>6 من شعبان 1447هـ الموافق الأحد, 25 كانون الثاني/يناير 2026م</p></td>
<td><a href="/ar/index.php/ameer/political-questions/1001.html"><img alt="click"/></a></td></tr>
<tr><td><h4>جواب سؤال: مسألة أخرى</h4><p>1 من رجب 1440هـ الموافق 8 آذار/مارس 2019م</p></td>
<td><a href="${URL_B}"><img/></a></td></tr>
</tbody></table></div>`;

const PAGE_HTML = `<html><head><meta property="og:title" content="جواب سؤال: الكفاح السياسي"/></head><body>
<div class="itemFullText">
<p>جواب سؤال</p><p>الكفاح السياسي</p><p>إلى فلان</p>
<p><strong>السؤال:</strong></p><p>هل الكفاح السياسي من الطريقة؟</p>
<p><strong>الجواب:</strong></p><p>وعليكم السلام ورحمة الله وبركاته</p><p>إن العمل السياسي والفكري من الطريقة.</p>
<p>أخوكم عطاء بن خليل أبو الرشتة</p><p>6 شعبان 1447هـ</p><p>الموافق 2026/01/25م</p>
</div><a href="/ar/index.php/download/36068_x.html">pdf</a></body></html>`;

describe("parse", () => {
  it("membaca entri indeks: judul, URL absolut, dan baris tanggal", () => {
    const entries = parseIndex(INDEX_HTML);
    expect(entries).toEqual([
      { title: "جواب سؤال: الكفاح السياسي", url: URL_A, dateText: "6 من شعبان 1447هـ الموافق الأحد, 25 كانون الثاني/يناير 2026م" },
      { title: "جواب سؤال: مسألة أخرى", url: URL_B, dateText: "1 من رجب 1440هـ الموافق 8 آذار/مارس 2019م" },
    ]);
  });

  it("membaca tanggal Masehi dan Hijriah", () => {
    expect(parseGregorian("الموافق 2026/01/25م")).toBe("2026-01-25");
    expect(parseGregorian("الأحد, 25 كانون الثاني/يناير 2026م")).toBe("2026-01-25");
    expect(parseGregorian("8 آذار/مارس 2019م")).toBe("2019-03-08");
    expect(parseHijri("6 من شعبان 1447هـ الموافق")).toBe("6 من شعبان 1447هـ");
  });

  it("memisahkan pertanyaan, jawaban, dan tanggal dari halaman", () => {
    const p = parseAnswerPage(PAGE_HTML, URL_A);
    expect(p).toMatchObject({
      title: "جواب سؤال: الكفاح السياسي",
      question: "هل الكفاح السياسي من الطريقة؟",
      answer: "وعليكم السلام ورحمة الله وبركاته\nإن العمل السياسي والفكري من الطريقة.",
      hijriDate: "6 شعبان 1447هـ",
      gregorianDate: "2026-01-25",
      pdfUrl: "https://www.hizb-ut-tahrir.info/ar/index.php/download/36068_x.html",
    });
    expect(p?.text.split("\n")).toHaveLength(11);
  });

  it("mengembalikan null bila isi artikel tidak ada", () => {
    expect(parseAnswerPage("<html><body><p>lain</p></body></html>", URL_B)).toBeNull();
  });

  it("membuat kunci file dari host dan nomor artikel", () => {
    expect(keyFromUrl(URL_A)).toBe("www.hizb-ut-tahrir.info_1001");
  });
});

describe("importAnswers + query", () => {
  let dir: string;
  let db: DB;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "tabanni-answers-"));
    process.env.TABANNI_ANSWERS_DIR = dir;
    saveRaw(URL_A, PAGE_HTML);
    saveRaw(URL_B, "<html><body>bukan artikel</body></html>");
    db = openDatabase(":memory:");
  });
  afterAll(() => {
    db.close();
    delete process.env.TABANNI_ANSWERS_DIR;
    rmSync(dir, { recursive: true, force: true });
  });

  it("mengimpor yang bisa diurai dan mencatat yang tidak", () => {
    const r = importAnswers(db, parseIndex(INDEX_HTML));
    expect(r.imported).toBe(1);
    expect(r.skipped.map((s) => s.url)).toEqual([URL_B]);
  });

  it("secara bawaan hanya mencari yang berstatus tabanni", () => {
    expect(searchAnswers(db, "الكفاح السياسي")).toEqual([]);
    expect(searchAnswers(db, "الكفاح السياسي", { tabanniStatus: ["undetermined"] })).toHaveLength(1);
  });

  it("status yang diisi admin tidak tertimpa oleh impor ulang", () => {
    expect(setAnswerStatus(db, "tabanni", "all")).toBe(1);
    importAnswers(db, parseIndex(INDEX_HTML));
    const [hit] = searchAnswers(db, "العمل السياسي");
    expect(hit).toMatchObject({ tabanni_status: "tabanni", gregorian_date: "2026-01-25", source_url: URL_A });
  });

  it("menyaring berdasarkan tahun", () => {
    expect(searchAnswers(db, "الكفاح", { yearTo: 2025 })).toEqual([]);
    expect(searchAnswers(db, "الكفاح", { yearFrom: 2026 })).toHaveLength(1);
  });

  it("getAnswer mengembalikan teks utuh dan catatan kutipan", () => {
    const [hit] = searchAnswers(db, "الكفاح");
    const a = getAnswer(db, hit!.id);
    expect(a.question).toBe("هل الكفاح السياسي من الطريقة؟");
    expect(a.citation_note).toMatch(/source_url/);
    expect(() => getAnswer(db, 9999)).toThrow(/tidak ditemukan/);
  });
});
