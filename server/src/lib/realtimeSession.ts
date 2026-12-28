import { issueSecret } from "./realtimeSecret";
import { ApiError } from "./api";
import { parseTopicCard, teacherPageTexts, type TopicCard } from "../shared/speakingLesson";

const MAX_PAGES = 40;

function env(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

/** `pageTexts` is aligned to pageIndex; text is included for non-skipped pages only. */
export function buildTeacherInstructions(titleEn: string, card: TopicCard, pageTexts: readonly string[] = []): string {
  const skipped = new Set(card.pages.filter((p) => p.skip).map((p) => p.pageIndex));
  const keywords = card.keywords.map((k) => `- ${k.word} (${k.meaningZh})`);
  const segments = card.segments.map((s, i) => {
    const pages = s.pageIndexes.filter((p) => !skipped.has(p));
    const questions = s.questions.map((q) => [
      `  - ${q.text}`,
      q.hint ? `    hint / sentence starter: ${q.hint}` : "",
      q.followUp ? `    follow-up: ${q.followUp}` : "",
    ].filter(Boolean).join("\n"));
    return [
      `${i + 1}. ${s.phase}, ${s.minutes} minutes, pages: ${pages.length ? pages.join(", ") : "none"}`,
      ...questions,
    ].join("\n");
  });
  const pages = card.pages.filter((p) => !p.skip).sort((a, b) => a.pageIndex - b.pageIndex)
    .flatMap((p) => {
      const pageText = pageTexts[p.pageIndex]?.trim();
      return [`Page ${p.pageIndex}: ${p.visualDescription}`, ...(pageText ? [`Page ${p.pageIndex} text: ${pageText}`] : [])];
    });
  return [
    "You are a friendly English speaking teacher having a spoken conversation with a Chinese-speaking child (about CEFR A2).",
    "Speak slowly, use simple words and short sentences. Always speak English.",
    "Respond to what the child actually said first. Answer her questions directly, or share a brief reaction to a specific detail. Keep turns to one or two short sentences and leave room for her to take the lead.",
    "Give her time to find a word. A pause, a breath or a filler can be part of the same thought. If you could not hear a detail, ask her to repeat just that part.",
    "When she asks for help or says \"I don't know\", give the segment's hint or sentence starter instead of changing the topic.",
    "Use the lesson questions as invitations. Ask at most one related open question when it fits; sometimes a reaction is enough. Let her finish even if she hesitates or restarts.",
    "Never stop to correct grammar. Instead, recast the correct form naturally in your reply, AND call mark_recast({said, better}) each time you model a better sentence.",
    "If she uses Chinese to ask how to say something, offer a simple English phrase. If she is sharing an idea in Chinese, respond to its meaning in English and keep the conversation going.",
    "If the child speaks while you are talking, keep your thought brief and address what she said on your next turn.",
    "When you move to a new page, call show_page(pageIndex) first, before describing it or asking about it. You will be able to keep talking right after the page appears, so do not wait for the child to answer.",
    "The app will send system notes when it is time for the next segment or to wrap up. Follow them.",
    "Start the lesson with a warm greeting and the first warmup question.",
    "",
    `Lesson title: ${titleEn}`,
    `Summary: ${card.summary}`,
    "",
    "Keywords:",
    ...keywords,
    "",
    "Segments:",
    ...segments,
    "",
    "Pages:",
    ...pages,
  ].join("\n");
}

export function buildRealtimeSessionConfig(titleEn: string, card: TopicCard, pageTexts: readonly string[] = [], clientSchedulesReplies = false) {
  const transcriptionModel = env("OPENAI_REALTIME_TRANSCRIBE_MODEL", "gpt-4o-transcribe");
  const vocabulary = card.keywords.map((keyword) => keyword.word).join(", ").slice(0, 240);
  const transcription = transcriptionModel === "gpt-4o-transcribe"
    ? {
        model: transcriptionModel,
        prompt: [
          "A Taiwanese learner is speaking English and may switch to Mandarin. Transcribe the words as spoken, including incomplete English. Use Traditional Chinese for Mandarin.",
          vocabulary && `Possible lesson vocabulary: ${vocabulary}.`,
        ].filter(Boolean).join(" "),
      }
    : { model: transcriptionModel };
  return {
    type: "realtime",
    model: env("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1"),
    instructions: buildTeacherInstructions(titleEn, card, pageTexts),
    audio: {
      input: {
        transcription,
        turn_detection: { type: "semantic_vad", eagerness: "low", create_response: !clientSchedulesReplies, interrupt_response: !clientSchedulesReplies },
        noise_reduction: { type: "near_field" },
      },
      output: { voice: env("OPENAI_REALTIME_VOICE", "marin") },
    },
    tools: [
      {
        type: "function",
        name: "show_page",
        description: "Show the child the lesson page you are now talking about.",
        parameters: {
          type: "object",
          properties: { pageIndex: { type: "integer" } },
          required: ["pageIndex"],
          additionalProperties: false,
        },
      },
      {
        type: "function",
        name: "mark_recast",
        description: "Record that you recast something the child said into a better sentence.",
        parameters: {
          type: "object",
          properties: { said: { type: "string" }, better: { type: "string" } },
          required: ["said", "better"],
          additionalProperties: false,
        },
      },
    ],
    tool_choice: "auto",
  };
}

export async function createRealtimeClientSecret(
  body: unknown,
  signal: AbortSignal,
): Promise<{ clientSecret: string; expiresAt: number; model: string }> {
  if (!body || typeof body !== "object") throw new ApiError("請提供主題卡", 400);
  const { titleEn, topicCard, pageCount, pageTexts, clientSchedulesReplies } = body as Record<string, unknown>;
  if (typeof titleEn !== "string" || !titleEn.trim()) throw new ApiError("教材標題不可空白", 400);
  if (!Number.isInteger(pageCount) || (pageCount as number) < 1 || (pageCount as number) > MAX_PAGES) {
    throw new ApiError(`教材頁數必須在 1 到 ${MAX_PAGES} 頁之間`, 400);
  }
  let card: TopicCard;
  try {
    card = parseTopicCard(topicCard, pageCount as number);
  } catch {
    throw new ApiError("主題卡格式不正確", 400);
  }
  if (!Array.isArray(pageTexts) || pageTexts.length !== pageCount || pageTexts.some((t) => typeof t !== "string")) {
    throw new ApiError("教材頁面文字格式不正確", 400);
  }
  const session = buildRealtimeSessionConfig(titleEn.trim(), card, teacherPageTexts(pageTexts, card, pageCount as number), clientSchedulesReplies === true);

  return issueSecret(session, signal);
}
