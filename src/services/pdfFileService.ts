import {
  Timestamp, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where,
} from "../utils/firestore";
import { auth, db } from "../utils/firebaseUtil";
import { sha256Hex } from "../utils/sha256";
import { deleteAllBookMarks } from "./bookMarkService";
import { supabase, STORAGE_BUCKET } from "../utils/supabaseClient";

export const MAX_PDF_MB = 50;

/** An uploaded PDF, shared by the reader and the speaking lessons. */
export interface PdfFile {
  /** SHA-256 of the content, so uploading the same PDF twice keeps one copy. */
  id: string;
  name: string;
  size: number;
  /** Last time it was uploaded or chosen. */
  usedAt: Date;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("請先登入 (not signed in)");
  return uid;
}

const filesCol = (uid: string) => collection(db, "users", uid, "pdfFiles");
const fileDoc = (uid: string, id: string) => doc(db, "users", uid, "pdfFiles", id);
// Storage access is granted per top folder, then per uid; this folder is already allowed.
const storagePath = (uid: string, id: string) => `speaking-lessons/${uid}/files/${id}.pdf`;

/** Returns the id of the stored file. */
export async function savePdfFile(file: File): Promise<string> {
  const uid = requireUid();
  if (file.size > MAX_PDF_MB * 1024 * 1024) throw new Error(`檔案超過 ${MAX_PDF_MB} MB`);
  const id = await sha256Hex(file);

  // The record is written last, so a listed file is always there to open.
  if (!(await getDoc(fileDoc(uid, id))).exists()) {
    const { error } = await supabase.storage.from(STORAGE_BUCKET)
      .upload(storagePath(uid, id), file, { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(error.message || "上傳失敗");
  }
  await setDoc(fileDoc(uid, id), { name: file.name, size: file.size, usedAt: Timestamp.now() });
  return id;
}

export async function listPdfFiles(): Promise<PdfFile[]> {
  const snapshot = await getDocs(query(filesCol(requireUid()), orderBy("usedAt", "desc")));
  return snapshot.docs.map((d) => {
    const data = d.data();
    return { id: d.id, name: data.name, size: data.size, usedAt: data.usedAt.toDate() };
  });
}

export async function openPdfFile({ id, name }: Pick<PdfFile, "id" | "name">): Promise<File> {
  const uid = requireUid();
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(storagePath(uid, id));
  if (error || !data) throw new Error(error?.message || "下載失敗");
  // Only affects the order of the list.
  void updateDoc(fileDoc(uid, id), { usedAt: Timestamp.now() }).catch(() => undefined);
  return new File([data], name, { type: "application/pdf" });
}

export async function deletePdfFile(id: string): Promise<void> {
  const uid = requireUid();
  // The bookshelf offers no lesson's PDF for deletion, but its list may be out of date.
  const lessons = await getDocs(query(collection(db, "users", uid, "speakingLessons"), where("pdfFileId", "==", id)));
  if (!lessons.empty) throw new Error("口說課正在使用這個檔案");
  await deleteAllBookMarks(id);
  const { error } = await supabase.storage.from(STORAGE_BUCKET).remove([storagePath(uid, id)]);
  if (error) throw new Error(error.message || "刪除失敗");
  await deleteDoc(fileDoc(uid, id));
}
