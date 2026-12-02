import { describe, expect, it } from "vitest";
import { normalisasi } from "./normalisasi.ts";

describe("normalisasi", () => {
  it("menghapus harakat, tanwin, dan syadah", () => {
    expect(normalisasi("وَأَطِيعُواْ الرَّسُولَ")).toBe("واطيعوا الرسول");
    expect(normalisasi("تِبْيَاناً لِّكُلِّ شيءٍ")).toBe("تبيانا لكل شيء");
  });

  it("menghapus kashida", () => {
    expect(normalisasi("الســـلطة")).toBe("السلطه");
  });

  it("menyeragamkan alif, alif maqsurah, dan ta marbutah", () => {
    expect(normalisasi("أإآٱ")).toBe("اااا");
    expect(normalisasi("على")).toBe("علي");
    expect(normalisasi("الديمقراطية")).toBe("الديمقراطيه");
  });

  it("mengubah angka Arab ke angka Latin", () => {
    expect(normalisasi("سنة ١٤١٠ هـ")).toBe("سنه 1410 ه");
    expect(normalisasi("۱۹۹۰")).toBe("1990");
  });

  it("mengurai ligatur ﷺ", () => {
    expect(normalisasi("الرسول ﷺ")).toBe("الرسول صلي الله عليه وسلم");
  });

  it("merapikan spasi", () => {
    expect(normalisasi("  نظام \n\n كفر ")).toBe("نظام كفر");
  });
});
