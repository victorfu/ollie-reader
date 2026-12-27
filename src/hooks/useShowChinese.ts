import { useState } from "react";

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** Whether speech sentences show their Chinese translation. Off until the reader turns it on. */
export function useShowChinese(userId: string | undefined) {
  const key = JSON.stringify(["speechShowChinese", userId]);
  const [state, setState] = useState(() => ({ key, shown: read(key) }));
  if (state.key !== key) setState({ key, shown: read(key) });

  function change(shown: boolean) {
    setState({ key, shown });
    try {
      if (shown) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {
      // Keep the choice for this visit when browser storage is disabled.
    }
  }

  return [state.shown, change] as const;
}
