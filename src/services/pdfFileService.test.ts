import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getDoc: vi.fn(), getDocs: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(),
  upload: vi.fn(), download: vi.fn(), remove: vi.fn(),
}));
vi.mock("../utils/firestore", () => ({
  ...m, Timestamp: { now: () => "now" }, doc: (_db: unknown, ...path: string[]) => path.join("/"),
  collection: vi.fn(), orderBy: vi.fn(), query: vi.fn(), where: vi.fn(),
}));
const deleteAllBookMarks = vi.hoisted(() => vi.fn());
vi.mock("./bookMarkService", () => ({ deleteAllBookMarks }));
vi.mock("../utils/firebaseUtil", () => ({ auth: { currentUser: { uid: "u" } }, db: {} }));
vi.mock("../utils/supabaseClient", () => ({
  STORAGE_BUCKET: "b", supabase: { storage: { from: () => m } },
}));
import { deletePdfFile, MAX_PDF_MB, openPdfFile, savePdfFile } from "./pdfFileService";

// SHA-256 of "abc"
const id = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const path = `speaking-lessons/u/files/${id}.pdf`;
const pdf = (name = "a.pdf") => new File(["abc"], name);

beforeEach(() => {
  vi.resetAllMocks();
  m.getDoc.mockResolvedValue({ exists: () => false });
  m.getDocs.mockResolvedValue({ empty: true });
  for (const call of [m.upload, m.remove]) call.mockResolvedValue({ error: null });
  m.updateDoc.mockResolvedValue(undefined);
});

it("keeps one copy per content and lists it only once stored", async () => {
  m.upload.mockResolvedValueOnce({ error: { message: "denied" } });
  await expect(savePdfFile(pdf())).rejects.toThrow("denied");
  expect(m.setDoc).not.toHaveBeenCalled();
  await savePdfFile(pdf());
  expect(m.upload.mock.lastCall![0]).toBe(path);
  expect(m.setDoc).toHaveBeenCalledWith(`users/u/pdfFiles/${id}`, { name: "a.pdf", size: 3, usedAt: "now" });
  m.getDoc.mockResolvedValue({ exists: () => true });
  await savePdfFile(pdf("renamed.pdf"));
  expect(m.upload).toHaveBeenCalledTimes(2);
  expect(m.setDoc.mock.lastCall![1].name).toBe("renamed.pdf");
});

it("rejects files over the limit before uploading", async () => {
  const big = pdf();
  Object.defineProperty(big, "size", { value: MAX_PDF_MB * 1024 * 1024 + 1 });
  await expect(savePdfFile(big)).rejects.toThrow("50 MB");
  expect(m.upload).not.toHaveBeenCalled();
});

it("opens a stored file under its name, and keeps the record when deleting the file fails", async () => {
  m.download.mockResolvedValue({ data: new Blob(["abc"]), error: null });
  const file = await openPdfFile({ id, name: "課本.pdf" });
  expect(file).toMatchObject({ name: "課本.pdf", type: "application/pdf", size: 3 });
  expect(m.download).toHaveBeenCalledWith(path);
  m.remove.mockResolvedValueOnce({ error: { message: "offline" } });
  await expect(deletePdfFile(id)).rejects.toThrow("offline");
  expect(m.deleteDoc).not.toHaveBeenCalled();
  await deletePdfFile(id);
  expect(m.deleteDoc).toHaveBeenCalledWith(`users/u/pdfFiles/${id}`);
});

it("never deletes the PDF of a lesson", async () => {
  m.getDocs.mockResolvedValue({ empty: false });
  await expect(deletePdfFile(id)).rejects.toThrow("口說課");
  expect(m.remove).not.toHaveBeenCalled();
  expect(deleteAllBookMarks).not.toHaveBeenCalled();
});

it("deletes the marks made on a file with it", async () => {
  await deletePdfFile(id);
  expect(deleteAllBookMarks).toHaveBeenCalledWith(id);
});
