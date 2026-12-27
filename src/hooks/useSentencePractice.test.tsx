import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PracticeSentence } from "../types/sentencePractice";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  addSentences: vi.fn(),
  insertSentenceAfter: vi.fn(),
  getSpeechSentences: vi.fn(),
  updateSentence: vi.fn(),
  deleteSentence: vi.fn(),
  clearSpeechSentences: vi.fn(),
  updateSentenceOrders: vi.fn(),
  fillSentenceTranslation: vi.fn(),
  translateWithAI: vi.fn(),
  getWordDefinition: vi.fn(),
}));

vi.mock("./useAuth", () => ({ useAuth: mocks.useAuth }));
vi.mock("../services/sentencePracticeService", () => ({
  addSentences: mocks.addSentences,
  insertSentenceAfter: mocks.insertSentenceAfter,
  fillSentenceTranslation: mocks.fillSentenceTranslation,
  getSpeechSentences: mocks.getSpeechSentences,
  updateSentence: mocks.updateSentence,
  deleteSentence: mocks.deleteSentence,
  clearSpeechSentences: mocks.clearSpeechSentences,
  updateSentenceOrders: mocks.updateSentenceOrders,
}));
vi.mock("../services/aiService", () => ({
  translateWithAI: mocks.translateWithAI,
  getWordDefinition: mocks.getWordDefinition,
}));

import { useSentencePractice } from "./useSentencePractice";

type HookValue = ReturnType<typeof useSentencePractice>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function sentence(id: string, speechId: string, order = 0): PracticeSentence {
  return {
    id,
    speechId,
    order,
    userId: "user-1",
    english: `${id} English`,
    chinese: `${id} Chinese`,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

describe("useSentencePractice operation ownership", () => {
  let container: HTMLDivElement;
  let root: Root;
  let current: HookValue;

  const Harness = ({ activeSpeechId }: { activeSpeechId: string }) => {
    const hookValue = useSentencePractice(activeSpeechId);
    useEffect(() => {
      current = hookValue;
    }, [hookValue]);
    return null;
  };

  const renderSpeech = async (speechId: string) => {
    await act(async () => {
      root.render(<Harness activeSpeechId={speechId} />);
    });
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.fillSentenceTranslation.mockResolvedValue(true);
    mocks.addSentences.mockResolvedValue([{ id: "a-new", order: -1 }]);
    mocks.useAuth.mockReturnValue({ user: { uid: "user-1" } });
    mocks.getSpeechSentences.mockResolvedValue({
      sentences: [],
      hasMore: false,
      lastDocId: undefined,
    });
    mocks.clearSpeechSentences.mockResolvedValue(undefined);
    mocks.updateSentenceOrders.mockResolvedValue([]);
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("inserts immediately below the selected row and pages from an inserted last row", async () => {
    mocks.getSpeechSentences.mockResolvedValueOnce({
      sentences: [sentence("a", "s"), sentence("b", "s", 1)], hasMore: true, lastDocId: "b",
    }).mockResolvedValueOnce({ sentences: [sentence("c", "s", 2)], hasMore: false, lastDocId: "c" });
    mocks.insertSentenceAfter.mockResolvedValueOnce({ id: "x", order: 0.5, adjusted: new Map() })
      .mockResolvedValueOnce({ id: "y", order: 1.5, adjusted: new Map() });
    mocks.translateWithAI.mockResolvedValue("譯文");
    await renderSpeech("s");
    await act(async () => { await current.saveSentence("Middle", undefined, "a"); });
    expect(current.sentences.map(line => line.id)).toEqual(["a", "x", "b"]);
    expect(current.sentences[1].chinese).toBe("譯文");
    await act(async () => { await current.saveSentence("Boundary", undefined, "b"); });
    await act(async () => { await current.loadMore(); });
    expect(mocks.getSpeechSentences).toHaveBeenLastCalledWith("user-1", "s", { cursor: "y" });
    expect(current.sentences.map(line => line.id)).toEqual(["a", "x", "b", "y", "c"]);
    expect(mocks.addSentences).not.toHaveBeenCalled();
  });

  it("does not silently prepend if insertion fails", async () => {
    await renderSpeech("s");
    mocks.insertSentenceAfter.mockResolvedValue(null);
    await act(async () => {
      expect((await current.saveSentence("Draft", undefined, "gone")).success).toBe(false);
    });
    expect(mocks.addSentences).not.toHaveBeenCalled();
    expect(mocks.translateWithAI).not.toHaveBeenCalled();
    expect(current.sentences).toHaveLength(0);
  });

  it("does not append an old speech load-more response after switching", async () => {
    const oldPage = deferred<{
      sentences: PracticeSentence[];
      hasMore: boolean;
      lastDocId?: string;
    }>();
    mocks.getSpeechSentences.mockImplementation(
      (_userId: string, activeSpeechId: string, filters?: { cursor?: string }) => {
        if (activeSpeechId === "speech-a" && filters?.cursor) {
          return oldPage.promise;
        }
        if (activeSpeechId === "speech-a") {
          return Promise.resolve({
            sentences: [sentence("a-1", "speech-a")],
            hasMore: true,
            lastDocId: "a-1",
          });
        }
        return Promise.resolve({
          sentences: [sentence("b-1", "speech-b")],
          hasMore: false,
          lastDocId: "b-1",
        });
      },
    );

    await renderSpeech("speech-a");
    let loadMorePromise!: Promise<void>;
    act(() => {
      loadMorePromise = current.loadMore();
    });
    await renderSpeech("speech-b");
    expect(current.sentences.map((item) => item.id)).toEqual(["b-1"]);

    await act(async () => {
      oldPage.resolve({
        sentences: [sentence("a-2", "speech-a", 1)],
        hasMore: false,
        lastDocId: "a-2",
      });
      await loadMorePromise;
    });

    expect(current.sentences.map((item) => item.id)).toEqual(["b-1"]);
    expect(current.hasMore).toBe(false);
  });

  it("saves one intact passage before translating and releases the dialog while translation is pending", async () => {
    const saving = deferred<{ id: string; order: number }[]>();
    const translation = deferred<string>();
    mocks.addSentences.mockReturnValueOnce(saving.promise);
    mocks.translateWithAI.mockReturnValueOnce(translation.promise);
    const english = "One sentence. Another!\nA new line.";
    await renderSpeech("speech-a");
    let result!: ReturnType<HookValue["saveSentence"]>;
    act(() => { result = current.saveSentence(english); });
    expect(mocks.addSentences).toHaveBeenCalledWith([
      { english, chinese: "", userId: "user-1", speechId: "speech-a" },
    ]);
    expect(current.isProcessing).toBe(true);
    expect(mocks.translateWithAI).not.toHaveBeenCalled();
    await act(async () => {
      saving.resolve([{ id: "first", order: -1 }]);
      expect((await result).success).toBe(true);
    });
    expect(current.isProcessing).toBe(false);
    expect(current.sentences[0]).toMatchObject({ english, chinese: "" });
    expect(mocks.translateWithAI).toHaveBeenCalledWith(english, expect.any(AbortSignal));

    mocks.translateWithAI.mockResolvedValueOnce("第二筆");
    await act(async () => { await current.saveSentence("Next."); });
    const second = current.sentences[0];
    expect(second.chinese).toBe("第二筆");
    await act(async () => translation.resolve("整段翻譯"));
    expect(mocks.fillSentenceTranslation).toHaveBeenLastCalledWith("first", english, "整段翻譯");
    expect(current.sentences[0]).toBe(second);
    expect(current.sentences[1].chinese).toBe("整段翻譯");
  });

  it("does not translate a failed save and keeps saved English if translation fails", async () => {
    mocks.addSentences.mockRejectedValueOnce(new Error("offline"));
    mocks.translateWithAI.mockRejectedValueOnce(new Error("unavailable"));
    await renderSpeech("speech-a");
    const notify = vi.fn();
    await act(async () => {
      expect((await current.saveSentence("Draft.")).success).toBe(false);
    });
    expect(mocks.translateWithAI).not.toHaveBeenCalled();
    expect(current.sentences).toEqual([]);
    await act(async () => {
      expect((await current.saveSentence("Draft.", notify)).success).toBe(true);
    });
    expect(current.sentences[0]).toMatchObject({ english: "Draft.", chinese: "" });
    expect(notify).toHaveBeenCalledOnce();
    expect(mocks.fillSentenceTranslation).not.toHaveBeenCalled();
  });

  it.each(["switch", "edit", "delete", "clear"])("ignores late translation after %s", async (action) => {
    const translation = deferred<string>();
    mocks.translateWithAI.mockReturnValueOnce(translation.promise).mockResolvedValueOnce("新內容");
    await renderSpeech("speech-a");
    await act(async () => { await current.saveSentence("Original."); });
    const signal = mocks.translateWithAI.mock.calls[0][1] as AbortSignal;
    if (action === "switch") await renderSpeech("speech-b");
    await act(async () => {
      if (action === "edit") await current.editSentence("a-new", "Updated.");
      if (action === "delete") await current.deleteSentence("a-new");
      if (action === "clear") await current.clearAll();
    });
    expect(signal.aborted).toBe(true);
    await act(async () => translation.resolve("舊內容"));
    expect(mocks.fillSentenceTranslation).not.toHaveBeenCalled();
    expect(current.sentences.map((item) => item.chinese)).toEqual(action === "edit" ? ["新內容"] : []);
  });

  it("does not resurrect an old save after an A-B-A switch", async () => {
    const saving = deferred<{ id: string; order: number }[]>();
    mocks.addSentences.mockReturnValueOnce(saving.promise);
    await renderSpeech("speech-a");
    let result!: ReturnType<HookValue["saveSentence"]>;
    act(() => { result = current.saveSentence("A sentence."); });
    expect(current.isProcessing).toBe(true);
    await renderSpeech("speech-b");
    await renderSpeech("speech-a");
    expect(current.isProcessing).toBe(false);
    await act(async () => {
      saving.resolve([{ id: "old", order: -1 }]);
      await result;
    });
    expect(current.sentences).toEqual([]);
    expect(mocks.translateWithAI).not.toHaveBeenCalled();
  });

  it("does not clear the new speech when an old speech clear finishes", async () => {
    const clearing = deferred<void>();
    mocks.clearSpeechSentences.mockReturnValue(clearing.promise);
    mocks.getSpeechSentences.mockImplementation((_userId: string, activeSpeechId: string) =>
      Promise.resolve({
        sentences: [sentence(`${activeSpeechId}-1`, activeSpeechId)],
        hasMore: false,
        lastDocId: `${activeSpeechId}-1`,
      }),
    );

    await renderSpeech("speech-a");
    let clearPromise!: ReturnType<HookValue["clearAll"]>;
    act(() => {
      clearPromise = current.clearAll("speech-a");
    });
    await renderSpeech("speech-b");

    await act(async () => {
      clearing.resolve();
      await clearPromise;
    });

    expect(mocks.clearSpeechSentences).toHaveBeenCalledWith("user-1", "speech-a");
    expect(current.sentences.map((item) => item.id)).toEqual(["speech-b-1"]);
  });

  it("does not apply an old speech reorder result to the new speech", async () => {
    const reordering = deferred<{ id: string; order: number }[]>();
    mocks.updateSentenceOrders.mockReturnValue(reordering.promise);
    mocks.getSpeechSentences.mockImplementation((_userId: string, activeSpeechId: string) =>
      Promise.resolve({
        sentences:
          activeSpeechId === "speech-a"
            ? [sentence("a-1", "speech-a", 0), sentence("a-2", "speech-a", 1)]
            : [sentence("b-1", "speech-b", 0)],
        hasMore: false,
        lastDocId: activeSpeechId === "speech-a" ? "a-2" : "b-1",
      }),
    );

    await renderSpeech("speech-a");
    const reordered = [current.sentences[1], current.sentences[0]];
    let reorderPromise!: ReturnType<HookValue["reorderSentences"]>;
    act(() => {
      reorderPromise = current.reorderSentences(reordered);
    });
    await renderSpeech("speech-b");

    await act(async () => {
      reordering.resolve([
        { id: "a-2", order: 0 },
        { id: "a-1", order: 1 },
      ]);
      await reorderPromise;
    });

    expect(mocks.updateSentenceOrders).toHaveBeenCalledWith("user-1", "speech-a", [
      "a-2",
      "a-1",
    ]);
    expect(current.sentences.map((item) => item.id)).toEqual(["b-1"]);
  });

  it("keeps a sentence added while a reorder request is in flight", async () => {
    const reordering = deferred<{ id: string; order: number }[]>();
    mocks.updateSentenceOrders.mockReturnValue(reordering.promise);
    mocks.translateWithAI.mockResolvedValue("新句子。");
    mocks.addSentences.mockResolvedValue([{ id: "a-new", order: -1 }]);
    mocks.getSpeechSentences.mockResolvedValue({
      sentences: [
        sentence("a-1", "speech-a", 0),
        sentence("a-2", "speech-a", 1),
      ],
      hasMore: false,
      lastDocId: "a-2",
    });

    await renderSpeech("speech-a");
    const reordered = [current.sentences[1], current.sentences[0]];
    let reorderPromise!: ReturnType<HookValue["reorderSentences"]>;
    act(() => {
      reorderPromise = current.reorderSentences(reordered);
    });

    await act(async () => {
      await current.saveSentence("New sentence.");
    });
    expect(current.sentences.map((item) => item.id)).toEqual([
      "a-new",
      "a-2",
      "a-1",
    ]);

    await act(async () => {
      reordering.resolve([
        { id: "a-2", order: 0 },
        { id: "a-1", order: 1 },
      ]);
      await reorderPromise;
    });

    expect(current.sentences.map((item) => item.id)).toEqual([
      "a-new",
      "a-2",
      "a-1",
    ]);
  });

  describe("editSentence", () => {
    const loadOne = async () => {
      mocks.getSpeechSentences.mockResolvedValue({
        sentences: [sentence("a-1", "speech-a")],
        hasMore: false,
        lastDocId: "a-1",
      });
      mocks.updateSentence.mockResolvedValue(undefined);
      await renderSpeech("speech-a");
    };

    const edit = async () => {
      let result!: Awaited<ReturnType<HookValue["editSentence"]>>;
      await act(async () => {
        result = await current.editSentence("a-1", "New English");
      });
      return result;
    };

    it("saves the English before translating and then stores the translation", async () => {
      await loadOne();
      const translating = deferred<string | null>();
      mocks.translateWithAI.mockReturnValue(translating.promise);

      let editPromise!: ReturnType<HookValue["editSentence"]>;
      await act(async () => {
        editPromise = current.editSentence("a-1", "New English");
      });
      expect(mocks.updateSentence).toHaveBeenCalledExactlyOnceWith("a-1", { english: "New English" });
      expect(current.sentences[0]).toMatchObject({ english: "New English", chinese: "a-1 Chinese" });

      let result!: Awaited<typeof editPromise>;
      await act(async () => {
        translating.resolve("新的中文");
        result = await editPromise;
      });
      expect(result).toMatchObject({ success: true });
      expect(result.translationFailed).toBeFalsy();
      expect(mocks.updateSentence).toHaveBeenLastCalledWith("a-1", { chinese: "新的中文" });
      expect(current.sentences[0]).toMatchObject({ english: "New English", chinese: "新的中文" });
    });

    it.each([
      ["throws", () => mocks.translateWithAI.mockRejectedValue(new Error("伺服器錯誤，請稍後再試"))],
      ["returns nothing", () => mocks.translateWithAI.mockResolvedValue(null)],
    ])("keeps the saved English when translation %s", async (_name, failTranslation) => {
      await loadOne();
      failTranslation();

      const result = await edit();

      expect(result).toMatchObject({ success: true, translationFailed: true });
      expect(mocks.updateSentence).toHaveBeenCalledExactlyOnceWith("a-1", { english: "New English" });
      expect(current.sentences[0]).toMatchObject({ english: "New English", chinese: "a-1 Chinese" });
    });

    it("reports a failure without translating when the save fails", async () => {
      await loadOne();
      mocks.updateSentence.mockRejectedValue(new Error("offline"));

      const result = await edit();

      expect(result).toMatchObject({ success: false, message: "offline" });
      expect(mocks.translateWithAI).not.toHaveBeenCalled();
      expect(current.sentences[0]).toMatchObject({ english: "a-1 English" });
    });
  });
});
