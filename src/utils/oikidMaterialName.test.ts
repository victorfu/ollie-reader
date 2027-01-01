import { describe, expect, it } from "vitest";
import { parseMaterialFileName } from "./oikidMaterialName";

const now = new Date(2026, 10, 28, 9, 5);

describe("parseMaterialFileName", () => {
  it("parses a regular class material", () => {
    expect(parseMaterialFileName("20261121_1830_7411789_Lv5 NCL A5 Unit 3.pdf", now)).toEqual({
      lessonId: "lv5-ncl-a5-unit-3",
      classId: "7411789",
      classDate: "2026-11-21T18:30",
      category: "regular",
      level: 5,
      unit: 3,
      titleEn: "Lv5 NCL A5 Unit 3",
      titleZh: undefined,
    });
  });

  it("parses a story with Chinese title", () => {
    const r = parseMaterialFileName("20261127_2000_7430724_[FW 歷史人文] Cindy Gets A New Pet - Cindy得到新寵物.pdf", now);
    expect(r.category).toBe("story");
    expect(r.titleEn).toBe("Cindy Gets A New Pet");
    expect(r.titleZh).toBe("Cindy得到新寵物");
    expect(r.lessonId).toBe("cindy-gets-a-new-pet");
    expect(r.classDate).toBe("2026-11-27T20:00");
  });

  it.each(["寓言童話", "自然科學", "旅遊生活"])("treats [FW %s] as story", (tag) => {
    expect(parseMaterialFileName(`20250101_1900_1_[FW ${tag}] Foo - 富.pdf`, now).category).toBe("story");
  });

  it("treats an unknown [FW] tag as other", () => {
    const r = parseMaterialFileName("20250101_1900_1_[FW 其他] Something - 中文.pdf", now);
    expect(r.category).toBe("other");
    expect(r.titleEn).toBe("Something");
  });

  it("treats a tagless OIKID name that is not Lv NCL Unit as other", () => {
    const r = parseMaterialFileName("20261121_1830_7411789_Lv5 NCL A5 Review.pdf", now);
    expect(r.category).toBe("other");
    expect(r.level).toBeUndefined();
    expect(r.unit).toBeUndefined();
  });

  it("parses conversation", () => {
    const r = parseMaterialFileName("20250101_1900_1_[FW 會話討論] Conversation Corner Let's Debate 1 - 會話角落 辯論 1.pdf", now);
    expect(r.category).toBe("conversation");
    expect(r.lessonId).toBe("conversation-corner-lets-debate-1");
  });

  it("parses phonics and strips the (NN) prefix", () => {
    const r = parseMaterialFileName("20250308_1900_5269137_[FW 發音] (21) Phonics Corner Phoneme n p r - 發音角落 音素 n p r 課程.pdf", now);
    expect(r.category).toBe("phonics");
    expect(r.titleEn).toBe("Phonics Corner Phoneme n p r");
    expect(r.lessonId).toBe("phonics-corner-phoneme-n-p-r");
  });

  it("maps the same material on two dates to one lessonId", () => {
    const a = parseMaterialFileName("20250308_1900_1_[FW 旅遊生活] Clothes, seasons and places - 衣服、季節和地點.pdf", now);
    const b = parseMaterialFileName("20261113_1900_2_[FW 旅遊生活] Clothes, seasons and places - 衣服、季節和地點.pdf", now);
    expect(a.lessonId).toBe(b.lessonId);
    expect(a.lessonId).toBe("clothes-seasons-and-places");
  });

  it("handles non-OIKID names", () => {
    const r = parseMaterialFileName("my notes.pdf", now);
    expect(r.category).toBe("other");
    expect(r.titleEn).toBe("my notes");
    expect(r.classId).toBeUndefined();
    expect(r.classDate).toBe("2026-11-28T09:05");
    expect(r.lessonId).toBe("my-notes");
  });

  it("keeps apart free-form names that differ only in Chinese", () => {
    const id = (name: string) => parseMaterialFileName(name, now).lessonId;
    expect(id("動物 Unit 1.pdf")).toMatch(/^unit-1-[0-9a-z]+$/);
    expect(id("動物 Unit 1.pdf")).toBe(id("動物 Unit 1.pdf"));
    expect(id("動物 Unit 1.pdf")).not.toBe(id("食物 Unit 1.pdf"));
    expect(id("Tom’s notes – 1.pdf")).toBe("toms-notes-1");
  });

  it("falls back to a stable hash for CJK-only titles", () => {
    const a = parseMaterialFileName("筆記.pdf", now);
    const b = parseMaterialFileName("筆記.pdf", now);
    expect(a.lessonId).toMatch(/^m-[0-9a-z]+$/);
    expect(a.lessonId).toBe(b.lessonId);
    expect(parseMaterialFileName("別的.pdf", now).lessonId).not.toBe(a.lessonId);
  });
});
