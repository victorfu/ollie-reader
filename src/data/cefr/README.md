# CEFR 詞表

[cefrLevels.json](cefrLevels.json) 供生詞本及單字練習使用，格式為 `{"apple":"A1"}`。在根目錄執行 `npm run build-cefr` 會連網下載兩份 CSV 並覆寫 JSON。

[建置腳本](../../../scripts/build-cefr-levels.mjs)依斜線拆分詞形、轉小寫、整理空白，只保留 A1–C2。重複詞條採最低級別。

| 級別 | 來源與署名 |
| --- | --- |
| A1–B2 | [The CEFR-J Wordlist Version 1.5](https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv). Compiled by Yukio Tono, Tokyo University of Foreign Studies. 版權屬 TUFS Tono Laboratory，供研究及商業使用時須標明來源。 |
| C1–C2 | [Octanove Vocabulary Profile 1.0](https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/octanove-vocabulary-profile-c1c2-1.0.csv)，CC BY-SA 4.0。 |

合併後的 `cefrLevels.json` 依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 授權。重新發佈請保留以上署名與授權說明。
