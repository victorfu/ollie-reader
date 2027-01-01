import { useEffect, useEffectEvent, useState } from "react";

const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");

async function filesIn(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return [await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const files: File[] = [];
  // Each read returns only part of a folder, and an empty list at its end.
  for (;;) {
    const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (entries.length === 0) return files;
    files.push(...(await Promise.all(entries.map(filesIn))).flat());
  }
}

/**
 * Takes files and folders dropped anywhere in the window, so a near miss does
 * not make the browser leave the app to show the file. Returns whether files
 * are being dragged over the window.
 */
export function useFileDrop(onFiles: (files: File[]) => void, onError: (error: unknown) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const receive = useEffectEvent(onFiles);
  const fail = useEffectEvent(onError);

  useEffect(() => {
    let active = true;
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "copy";
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      // The browser empties the drop as soon as this handler returns.
      const reads = Array.from(event.dataTransfer!.items, (item) => {
        const entry = item.webkitGetAsEntry();
        // Some sources offer a file without an entry.
        const file = entry ? null : item.getAsFile();
        return entry ? filesIn(entry) : file ? [file] : [];
      });
      Promise.all(reads).then((files) => {
        if (active) receive(files.flat());
      }, (error) => {
        if (active) fail(error);
      });
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      active = false;
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  return dragging;
}
