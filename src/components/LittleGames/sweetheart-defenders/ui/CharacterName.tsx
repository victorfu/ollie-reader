import { useLanguage } from "../../../../hooks/useLanguage";
import { HintText } from "../../../common/HintText";
import type { TowerCharacter } from "../types";
import { characterName } from "./names";

/**
 * 角色名。英文介面顯示英文名（中文名放在提示裡），中文介面顯示中文名。
 * 跟 <T> 是同一套雙語規則，只是名字來自角色資料而不是字典。
 */
export function CharacterName({
  character,
}: {
  character: Pick<TowerCharacter, "name" | "nameZh">;
}) {
  const { language, showHints } = useLanguage();
  const text = characterName(character, language);

  if (!showHints || text === character.nameZh) return <>{text}</>;

  return <HintText hint={character.nameZh}>{text}</HintText>;
}
