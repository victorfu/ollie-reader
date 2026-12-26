import { cachedModel, changedModel, modelVersion } from "./translationModelCache";
import { auth } from "../utils/firebaseUtil";
import { getUserSettings, saveUserSettings } from "./settingsService";

export async function readTranslationModel(): Promise<string | null> {
  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const model = await cachedModel(uid, async () => (await getUserSettings(uid))?.translationModel ?? null);
  if (auth.currentUser?.uid !== uid) throw new Error("Account changed while loading translation settings");
  return model;
}

export async function saveTranslationModel(uid: string, model: string | null) {
  const version = modelVersion();
  await saveUserSettings(uid, { translationModel: model });
  if (version === modelVersion() && auth.currentUser?.uid === uid) changedModel(uid, model);
}
