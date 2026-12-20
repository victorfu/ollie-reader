import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSpeeches } from "./useSpeeches";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const service = vi.hoisted(() => ({
  ensureSpeechesAndMigrate: vi.fn(),
  getDefaultSpeechId: vi.fn(),
  saveDefaultSpeechId: vi.fn(),
  watchSpeechWordCounts: vi.fn(),
  deleteSpeech: vi.fn(),
  renameSpeech: vi.fn(),
  createSpeech: vi.fn(),
  duplicateSpeech: vi.fn(),
}));
vi.mock("../services/speechService", () => service);
vi.mock("./useAuth", () => ({ useAuth: () => ({ user: { uid: "reader" } }) }));

describe("speech version defaults", () => {
  let root: Root;
  let current: ReturnType<typeof useSpeeches>;

  function Probe() {
    const speeches = useSpeeches();
    useEffect(() => {
      current = speeches;
    });
    return null;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    root = createRoot(document.createElement("div"));
    service.ensureSpeechesAndMigrate.mockResolvedValue([
      { id: "a", name: "City" },
      { id: "b", name: "Title" },
      { id: "c", name: "Practice" },
    ]);
    service.getDefaultSpeechId.mockResolvedValue(null);
    service.saveDefaultSpeechId.mockImplementation(async (_userId, id) => {
      service.getDefaultSpeechId.mockResolvedValue(id);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    localStorage.clear();
  });

  it("opens the account default ahead of the last selection and keeps switching separate", async () => {
    localStorage.setItem("ollie:currentSpeechId", "a");
    service.getDefaultSpeechId.mockResolvedValue("b");
    await act(async () => root.render(<Probe />));
    expect(service.getDefaultSpeechId).toHaveBeenCalledWith("reader");
    expect(current.currentSpeechId).toBe("b");
    act(() => current.setCurrentSpeechId("c"));
    expect(current.defaultSpeechId).toBe("b");
    expect(service.saveDefaultSpeechId).not.toHaveBeenCalled();

    await act(() => current.changeDefault("a"));
    expect(service.saveDefaultSpeechId).toHaveBeenCalledWith("reader", "a");
    expect(current.currentSpeechId).toBe("c");
    expect(current.defaultSpeechId).toBe("a");
    await act(() => current.refresh());
    expect(current.currentSpeechId).toBe("a");
    act(() => current.setCurrentSpeechId("c"));
    await act(() => current.changeDefault(null));
    expect(service.saveDefaultSpeechId).toHaveBeenLastCalledWith("reader", null);
    await act(() => current.refresh());
    expect(current.defaultSpeechId).toBeNull();
    expect(current.currentSpeechId).toBe("c");
  });

  it("ignores a missing default and falls back to a valid previous version", async () => {
    localStorage.setItem("ollie:currentSpeechId", "c");
    service.getDefaultSpeechId.mockResolvedValue("deleted");
    await act(async () => root.render(<Probe />));
    expect(current.defaultSpeechId).toBeNull();
    expect(current.currentSpeechId).toBe("c");
  });

  it("keeps the prior checkmark on save failure", async () => {
    service.getDefaultSpeechId.mockResolvedValue("b");
    service.saveDefaultSpeechId.mockRejectedValue(new Error("offline"));
    await act(async () => root.render(<Probe />));
    await expect(current.changeDefault("c")).rejects.toThrow("offline");
    expect(current.defaultSpeechId).toBe("b");
  });

  it("preserves the default through a rename and clears it after removal", async () => {
    service.getDefaultSpeechId.mockResolvedValue("b");
    await act(async () => root.render(<Probe />));
    await act(() => current.rename("b", "New title"));
    expect(current.defaultSpeechId).toBe("b");
    act(() => current.setCurrentSpeechId("c"));
    await act(() => current.remove("c"));
    expect(current.currentSpeechId).toBe("b");
    await act(() => current.remove("b"));
    expect(current.defaultSpeechId).toBeNull();
    expect(current.currentSpeechId).toBe("a");
  });
});
