export const MARK_COLORS = ["yellow", "green", "pink"] as const;
export type MarkColor = (typeof MARK_COLORS)[number];

/** Highlighted text in a book, with an optional note. */
export interface BookMark {
  id: string;
  page: number;
  color: MarkColor;
  /**
   * Flat x, y, width, height per line (Firestore has no nested arrays), all as
   * a fraction of the page width and measured from its top left corner.
   */
  rects: number[];
  text: string;
  /** Empty when there is no note. */
  note: string;
  createdAt: number;
}
