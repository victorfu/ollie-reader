import type { Definition } from "../types/vocabulary";

// Read complete JSON strings only, including escape sequences split across chunks.
// This projection is display-only. Persistence always parses the entire response.
export function dictionaryPreview(publish: (definitions: Definition[]) => void) {
  const definitions: Definition[] = [];
  let current: Definition | undefined;
  let key = "";
  let token = "";
  let escaped = false;
  let inDefinitions = false;
  let finished = false;
  return (delta: string) => {
    let changed = false;
    for (const char of delta) {
      if (finished) break;
      if (token) {
        token += char;
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') {
          let value: string;
          try {
            value = JSON.parse(token);
          } catch {
            finished = true;
            break;
          }
          token = "";
          if (!key) key = value;
          else {
            if (current && (key === "definitionChinese" || key === "definition" || key === "partOfSpeech")) {
              current[key] = value;
              changed = true;
            }
            key = "";
          }
        }
      } else if (char === '"') token = char;
      else if (char === "[" && key === "definitions") {
        inDefinitions = true;
        key = "";
      } else if (inDefinitions && char === "{") {
        current = { partOfSpeech: "", definition: "" };
        definitions.push(current);
      } else if (char === "}") current = undefined;
      else if (char === ",") key = "";
      else if (inDefinitions && char === "]") finished = true;
    }
    if (changed) {
      const visible = definitions.filter(d => d.definition || d.definitionChinese);
      if (visible.length) publish(visible.map(d => ({ ...d })));
    }
  };
}
