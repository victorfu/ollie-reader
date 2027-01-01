import type { LessonCategory } from "../../server/src/shared/speakingLesson";

export interface ParsedMaterial {
  lessonId: string;
  classId?: string;
  /** ISO "YYYY-MM-DDTHH:mm" (local time) */
  classDate: string;
  category: LessonCategory;
  level?: number;
  unit?: number;
  titleEn: string;
  titleZh?: string;
}

const OIKID_NAME = /^(\d{8})_(\d{4})_(\d+)_(.+)\.pdf$/i;
const REVIEW_SHEET = /_複習\.pdf$/i;
const FW_TAG = /^\[FW\s+([^\]]*)\]\s*/;
const LEADING_NUMBER = /^\(\d+\)\s*/;

const TAG_CATEGORY: Record<string, LessonCategory> = {
  "寓言童話": "story",
  "歷史人文": "story",
  "自然科學": "story",
  "旅遊生活": "story",
  "會話討論": "conversation",
  "發音": "phonics",
};
const REGULAR_TITLE = /\bLv\s*[345]\b.*\bNCL\b.*\bUnit\s*\d+/i;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function formatLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** FNV-1a 32-bit, base36. Synchronous and deterministic. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `m-${shortHash(title)}`;
}

/** Names in any format: "動物 Unit 1" and "食物 Unit 1" differ only in what a slug drops. */
function freeNameId(title: string): string {
  const slug = slugify(title);
  const name = title.normalize("NFC");
  return /[a-z0-9]/i.test(title) && /[^\x20-\x7E]/.test(name.replace(/[^\p{L}\p{N}]/gu, ""))
    ? `${slug}-${shortHash(name)}`
    : slug;
}

function splitTitle(raw: string): { titleEn: string; titleZh?: string } {
  const idx = raw.indexOf(" - ");
  if (idx < 0) return { titleEn: raw.trim() };
  const titleEn = raw.slice(0, idx).trim();
  const titleZh = raw.slice(idx + 3).trim();
  return { titleEn, titleZh: titleZh || undefined };
}

/** Main lesson PDFs only. A review sheet would get the same lesson id and replace the lesson's pages. */
export function isLessonMaterial(fileName: string): boolean {
  return /\.pdf$/i.test(fileName) && !REVIEW_SHEET.test(fileName);
}

export function parseMaterialFileName(fileName: string, now: Date): ParsedMaterial {
  const m = OIKID_NAME.exec(fileName);
  if (!m) {
    const titleEn = fileName.replace(/\.pdf$/i, "").trim();
    return { lessonId: freeNameId(titleEn), classDate: formatLocal(now), category: "other", titleEn };
  }

  const [, date, time, classId, rest] = m;
  const classDate = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}`;

  let body = rest.trim();
  let category: LessonCategory = "other";
  const tag = FW_TAG.exec(body);
  if (tag) {
    category = TAG_CATEGORY[tag[1].trim()] ?? "other";
    body = body.slice(tag[0].length).replace(LEADING_NUMBER, "");
  }

  const { titleEn, titleZh } = splitTitle(body);
  if (!tag && REGULAR_TITLE.test(titleEn)) category = "regular";
  const level = category === "regular" ? /\bLv\s*(\d+)/i.exec(titleEn) : null;
  const unit = category === "regular" ? /\bUnit\s*(\d+)/i.exec(titleEn) : null;

  return {
    lessonId: slugify(titleEn),
    classId,
    classDate,
    category,
    level: level ? Number(level[1]) : undefined,
    unit: unit ? Number(unit[1]) : undefined,
    titleEn,
    titleZh,
  };
}
