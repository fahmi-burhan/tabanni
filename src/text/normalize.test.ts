import { describe, expect, it } from "vitest";
import { normalize } from "./normalize.ts";

describe("normalize", () => {
  it("menghapus harakat, tanwin, dan syadah", () => {
    expect(normalize("وَأَطِيعُواْ الرَّسُولَ")).toBe("واطيعوا الرسول");
    expect(normalize("تِبْيَاناً لِّكُلِّ شيءٍ")).toBe("تبيانا لكل شيء");
  });

  it("menghapus kashida", () => {
    expect(normalize("الســـلطة")).toBe("السلطه");
  });

  it("menyeragamkan alif, alif maqsurah, dan ta marbutah", () => {
    expect(normalize("أإآٱ")).toBe("اااا");
    expect(normalize("على")).toBe("علي");
    expect(normalize("الديمقراطية")).toBe("الديمقراطيه");
  });

  it("mengubah angka Arab ke angka Latin", () => {
    expect(normalize("سنة ١٤١٠ هـ")).toBe("سنه 1410 ه");
    expect(normalize("۱۹۹۰")).toBe("1990");
  });

  it("mengurai ligatur ﷺ", () => {
    expect(normalize("الرسول ﷺ")).toBe("الرسول صلي الله عليه وسلم");
  });

  it("merapikan spasi", () => {
    expect(normalize("  نظام \n\n كفر ")).toBe("نظام كفر");
  });
});
