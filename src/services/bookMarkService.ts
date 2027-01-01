import {
  collection, deleteDoc, deleteField, doc, getDocs, onSnapshot, query, setDoc, where,
} from "../utils/firestore";
import { auth, db } from "../utils/firebaseUtil";
import type { BookMark } from "../types/bookMark";

// One document per page, with every mark under its own key: devices editing
// the same page merge instead of overwriting each other.
interface PageDoc {
  /** The PDF's content hash, as in `pdfFiles`. */
  bookId: string;
  page: number;
  marks: Record<string, Omit<BookMark, "id" | "page">>;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("請先登入 (not signed in)");
  return uid;
}

const pagesCol = (uid: string) => collection(db, "users", uid, "bookMarks");
const pageDoc = (uid: string, bookId: string, page: number) =>
  doc(db, "users", uid, "bookMarks", `${bookId}_${page}`);
const pagesOf = (uid: string, bookId: string) => query(pagesCol(uid), where("bookId", "==", bookId));

/** `unsaved` is true while a change has not reached the server. */
export function watchBookMarks(
  uid: string, bookId: string,
  onChange: (marks: BookMark[], unsaved: boolean) => void, onError: (error: unknown) => void,
): () => void {
  return onSnapshot(pagesOf(uid, bookId), { includeMetadataChanges: true }, (snapshot) => {
    const marks = snapshot.docs.flatMap((d) => {
      const { page, marks } = d.data() as PageDoc;
      return Object.entries(marks ?? {}).map(([id, mark]) => ({ ...mark, id, page }));
    });
    marks.sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
    onChange(marks, snapshot.metadata.hasPendingWrites);
  }, onError);
}

/** Adds or replaces one mark. Resolves once the server has it. */
export function saveBookMark(uid: string, bookId: string, { id, page, ...mark }: BookMark): Promise<void> {
  return setDoc(pageDoc(uid, bookId, page), { bookId, page, marks: { [id]: mark } }, { merge: true });
}

export function deleteBookMark(uid: string, bookId: string, { id, page }: BookMark): Promise<void> {
  return setDoc(pageDoc(uid, bookId, page), { bookId, page, marks: { [id]: deleteField() } }, { merge: true });
}

export async function deleteAllBookMarks(bookId: string): Promise<void> {
  const pages = await getDocs(pagesOf(requireUid(), bookId));
  await Promise.all(pages.docs.map((d) => deleteDoc(d.ref)));
}
