const ENGLISH_WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

export function countEnglishWords(text: string): number {
  return text.match(ENGLISH_WORD)?.length ?? 0;
}
