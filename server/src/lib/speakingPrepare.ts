import { ApiError } from "./api";
import {
  parseTopicCard, topicCardJsonSchema, type LessonCategory, type TopicCard,
} from "../shared/speakingLesson";

const CATEGORIES: readonly LessonCategory[] = ["regular", "story", "conversation", "phonics", "other"];
const DEFAULT_MODEL = "gpt-6-luna";
const MAX_PAGES = 40;
const IMAGE_URL = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;

interface PreparePage { pageIndex: number; text: string; imageDataUrl?: string }
interface ResponseMessage { type: string; content?: { type: string; text?: string }[] }

const CATEGORY_GUIDE: Record<LessonCategory, string> = {
  regular: "A regular lesson reader. Picture-talk discusses the pictures and the story or topic on each page.",
  story: "A storybook. Picture-talk follows the story page by page: what happens, how characters feel, what might happen next.",
  conversation: "A conversation lesson. Instead of picture-talk, turn the dialogues into role-play: the teacher plays one speaker and the child plays the other.",
  phonics: "A phonics lesson. Instead of picture-talk, use target-sound word games: say words with the sound, find the odd one out, make up words.",
  other: "General material. Use whatever picture-talk or activity fits the content.",
};

function parseBody(body: unknown) {
  if (!body || typeof body !== "object") throw new ApiError("請提供教材內容", 400);
  const { titleEn, titleZh, category, pages } = body as Record<string, unknown>;
  if (typeof titleEn !== "string" || !titleEn.trim()) throw new ApiError("教材標題不可空白", 400);
  if (titleZh !== undefined && typeof titleZh !== "string") throw new ApiError("教材中文標題格式不正確", 400);
  if (typeof category !== "string" || !CATEGORIES.includes(category as LessonCategory)) {
    throw new ApiError("不支援的教材類別", 400);
  }
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > MAX_PAGES) {
    throw new ApiError(`教材頁數必須在 1 到 ${MAX_PAGES} 頁之間`, 400);
  }
  const seen = new Set<number>();
  const clean: PreparePage[] = pages.map((raw) => {
    const page = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const { pageIndex, text, imageDataUrl } = page;
    if (!Number.isInteger(pageIndex) || (pageIndex as number) < 0 || (pageIndex as number) >= pages.length
      || seen.has(pageIndex as number)) {
      throw new ApiError("頁碼必須是 0 起算且不重複的整數", 400);
    }
    seen.add(pageIndex as number);
    if (typeof text !== "string") throw new ApiError("頁面文字格式不正確", 400);
    if (imageDataUrl !== undefined && (typeof imageDataUrl !== "string" || !IMAGE_URL.test(imageDataUrl))) {
      throw new ApiError("頁面圖片必須是 webp 或 jpeg 的 data URL", 400);
    }
    return { pageIndex: pageIndex as number, text, imageDataUrl: imageDataUrl as string | undefined };
  });
  clean.sort((a, b) => a.pageIndex - b.pageIndex);
  return { titleEn: titleEn.trim(), titleZh: (titleZh as string | undefined)?.trim(), category: category as LessonCategory, pages: clean };
}

function instructions(category: LessonCategory, pageCount: number): string {
  return [
    "You prepare a 'topic card' for a 25-minute spoken English conversation between an AI teacher and a Chinese-speaking child (about CEFR A2).",
    "The goal is to get the child talking, not to quiz her. Use simple, friendly language.",
    `Material type: ${CATEGORY_GUIDE[category]}`,
    `The material has ${pageCount} pages, numbered by pageIndex starting at 0. Return exactly one entry in pages for every pageIndex.`,
    "Mark OIKID 'Rules' / 上課規則 pages and pure title or cover pages with skip: true; all other pages skip: false.",
    "Write a concrete visualDescription for every page: what is pictured, who is there, what they do, colors and objects the teacher can ask about.",
    "keywords: 5 to 8 useful words with a Traditional Chinese meaning (meaningZh); set pageIndex when a word belongs to one page, otherwise null.",
    "segments: exactly 4, in this order, with minutes: warmup 3, picture-talk 10, personal 9, wrapup 3. pageIndexes lists the pages each segment uses (never skipped pages).",
    "Questions must be open-ended (no yes/no, no quizzing). Each has a hint (a sentence starter the child can use) and a followUp (a gentle next question).",
    "personal links the topic to the child's own life; wrapup lets her review and say what she liked.",
    "Answer only with JSON matching the schema.",
  ].join("\n");
}

export async function prepareTopicCard(body: unknown, signal: AbortSignal): Promise<{ topicCard: TopicCard; model: string }> {
  const lesson = parseBody(body);
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new ApiError("伺服器尚未設定 OpenAI API 金鑰", 503);
  const model = process.env.OPENAI_SPEAKING_PREP_MODEL?.trim() || DEFAULT_MODEL;

  const content: Record<string, string>[] = [{
    type: "input_text",
    text: `Title: ${lesson.titleEn}${lesson.titleZh ? ` (${lesson.titleZh})` : ""}`,
  }];
  for (const page of lesson.pages) {
    content.push({ type: "input_text", text: `--- Page ${page.pageIndex} ---\n${page.text}` });
    if (page.imageDataUrl) content.push({ type: "input_image", image_url: page.imageDataUrl });
  }

  signal.throwIfAborted();
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model,
        instructions: instructions(lesson.category, lesson.pages.length),
        input: [{ role: "user", content }],
        text: { format: { type: "json_schema", name: "topic_card", strict: true, schema: topicCardJsonSchema } },
        store: false,
      }),
    });
    if (response.status === 429) throw new ApiError("OpenAI 已達使用額度或請求頻率上限，請稍後再試", 429);
    if (!response.ok) throw new ApiError("OpenAI 請求失敗，請確認伺服器金鑰與模型權限", 502);
    const result = await response.json() as { status: string; output?: ResponseMessage[] };
    if (result.status !== "completed" || !Array.isArray(result.output)) {
      throw new ApiError("OpenAI 未傳回完整的主題卡，請稍後再試", 502);
    }
    const parts = result.output.filter((item) => item.type === "message").flatMap((item) => item.content ?? []);
    if (parts.some((part) => part.type === "refusal")) throw new ApiError("OpenAI 拒絕產生此教材的主題卡", 502);
    const raw = parts.filter((part) => part.type === "output_text").map((part) => part.text).join("").trim();
    let topicCard: TopicCard;
    try {
      topicCard = parseTopicCard(JSON.parse(raw), lesson.pages.length);
    } catch {
      throw new ApiError("OpenAI 傳回的主題卡格式不正確，請稍後再試", 502);
    }
    return { topicCard, model };
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof ApiError) throw err;
    throw new ApiError("無法取得 OpenAI 回應，請稍後再試", 502);
  }
}
