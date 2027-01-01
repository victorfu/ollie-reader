import { useCallback, useEffect, useMemo, useState } from "react";
import { deleteBookMark, saveBookMark, watchBookMarks } from "../services/bookMarkService";
import type { BookMark } from "../types/bookMark";
import { logger } from "../utils/logger";
import { sha256Hex } from "../utils/sha256";

/** Saving is normally quick; only mention it when it is not. */
const UNSAVED_DELAY_MS = 2000;
const NO_MARKS: BookMark[] = [];

interface OpenBook {
  file: File;
  uid: string;
  id: string;
  marks: BookMark[];
}

/** The highlights and notes of the open PDF, kept in sync across devices. */
export function useBookMarks(
  file: File | null, uid: string | undefined, onError: (action: "load" | "save") => void,
) {
  const [openBook, setOpenBook] = useState<OpenBook | null>(null);
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    if (!file || !uid) return;
    let active = true;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (error: unknown) => {
      if (!active) return;
      logger.error("Failed to load book marks", error);
      onError("load");
    };
    sha256Hex(file).then((id) => {
      if (!active) return;
      stop = watchBookMarks(uid, id, (marks, pending) => {
        if (!active) return;
        setOpenBook({ file, uid, id, marks });
        if (!pending) {
          clearTimeout(timer);
          timer = undefined;
          setUnsaved(false);
        } else {
          timer ??= setTimeout(() => setUnsaved(true), UNSAVED_DELAY_MS);
        }
      }, fail);
    }).catch(fail);
    return () => {
      active = false;
      stop?.();
      clearTimeout(timer);
      setUnsaved(false);
    };
  }, [file, uid, onError]);

  // Marks of the previous PDF or account must never show on this one.
  const book = openBook?.file === file && openBook?.uid === uid ? openBook : null;
  const bookId = book?.id;

  const write = useCallback((change: typeof saveBookMark, mark: BookMark) => {
    if (!uid || !bookId) return;
    change(uid, bookId, mark).catch((error: unknown) => {
      logger.error("Failed to save a book mark", error);
      onError("save");
    });
  }, [uid, bookId, onError]);
  const save = useCallback((mark: BookMark) => write(saveBookMark, mark), [write]);
  const remove = useCallback((mark: BookMark) => write(deleteBookMark, mark), [write]);

  return useMemo(() => ({
    ready: bookId !== undefined, marks: book?.marks ?? NO_MARKS, unsaved, save, remove,
  }), [bookId, book, unsaved, save, remove]);
}
