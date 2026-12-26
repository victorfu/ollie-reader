import { modelVersion, rememberModel } from "./translationModelCache";
import { doc, getDoc, setDoc, serverTimestamp } from "../utils/firestore";
import { db } from "../utils/firebaseUtil";
import type { UserSettings } from "../types/settings";
import type { ReadingMode } from "../types/pdf";

const SETTINGS_COLLECTION = "userSettings";

/**
 * Get user settings from Firestore
 */
export const getUserSettings = async (
  userId: string,
): Promise<UserSettings | null> => {
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, userId);
    const version = modelVersion();
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const data = docSnap.data();
      const translationModel = typeof data.translationModel === "string" ? data.translationModel : null;
      rememberModel(userId, translationModel, version);
      return {
        userId,
        ttsMode: data.ttsMode === "browser" ? "browser" : "api",
        ttsEngine: data.ttsEngine === "openai" ? "openai" : "edge",
        speechRate: (data.speechRate as number) ?? 1,
        readingMode: (data.readingMode as ReadingMode) || "word",
        translationModel,
        createdAt: data.createdAt?.toDate(),
        updatedAt: data.updatedAt?.toDate(),
      };
    }

    rememberModel(userId, null, version);
    return null;
  } catch (error) {
    console.error("Error getting user settings:", error);
    throw new Error("Failed to get user settings");
  }
};

/**
 * Save user settings to Firestore
 */
export const saveUserSettings = async (
  userId: string,
  settings: Partial<
    Pick<UserSettings, "ttsMode" | "ttsEngine" | "speechRate" | "readingMode" | "translationModel">
  >,
): Promise<void> => {
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, userId);
    const existingDoc = await getDoc(docRef);

    if (existingDoc.exists()) {
      // Update existing settings
      await setDoc(
        docRef,
        {
          ...settings,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } else {
      // Create new settings with defaults
      await setDoc(docRef, {
        ...settings,
        userId,
        ttsMode: settings.ttsMode || "api",
        ttsEngine: settings.ttsEngine ?? "edge",
        speechRate: settings.speechRate ?? 1,
        readingMode: settings.readingMode || "word",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
    }
  } catch (error) {
    console.error("Error saving user settings:", error);
    throw new Error("Failed to save user settings");
  }
};
