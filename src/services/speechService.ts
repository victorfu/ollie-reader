import {
  collection,
  addDoc,
  updateDoc,
  getDoc,
  runTransaction,
  doc,
  query,
  where,
  getDocs,
  onSnapshot,
  Timestamp,
  orderBy,
  writeBatch,
  type DocumentData,
} from "../utils/firestore";
import { logger } from "../utils/logger";
import { countEnglishWords } from "../utils/countEnglishWords";
import { db } from "../utils/firebaseUtil";
import type { Speech } from "../types/sentencePractice";
import { DEFAULT_SPEECH_NAME } from "../types/sentencePractice";

const SPEECH_COLLECTION = "speeches";
const SENTENCE_COLLECTION = "sentencePractice";

const userSentences = (userId: string) =>
  query(collection(db, SENTENCE_COLLECTION), where("userId", "==", userId));

export function watchSpeechWordCounts(
  userId: string,
  onCounts: (counts: Map<string, number> | null) => void,
) {
  return onSnapshot(
    userSentences(userId),
    { includeMetadataChanges: true },
    (snapshot) => {
      // A local snapshot may only contain previously loaded pages.
      if (snapshot.metadata.fromCache) return;
      const counts = new Map<string, number>();
      for (const document of snapshot.docs) {
        const { speechId, english } = document.data();
        if (!speechId || typeof english !== "string") continue;
        counts.set(speechId, (counts.get(speechId) ?? 0) + countEnglishWords(english));
      }
      onCounts(counts);
    },
    () => onCounts(null),
  );
}

// One pointer per account keeps the default independent of speech names and order.
const preferencesRef = (userId: string) =>
  doc(db, "users", userId, "sentencePractice", "preferences");

export async function getDefaultSpeechId(userId: string): Promise<string | null> {
  const snapshot = await getDoc(preferencesRef(userId));
  const id = snapshot.data()?.defaultSpeechId;
  return typeof id === "string" ? id : null;
}

export async function saveDefaultSpeechId(userId: string, speechId: string | null) {
  await runTransaction(db, async (transaction) => {
    if (speechId !== null) {
      const speech = await transaction.get(doc(db, SPEECH_COLLECTION, speechId));
      if (speech.data()?.userId !== userId) {
        throw new Error("Invalid default speech");
      }
    }
    transaction.set(preferencesRef(userId), { defaultSpeechId: speechId }, { merge: true });
  });
}

const toSpeech = (id: string, data: DocumentData): Speech => ({
  id,
  userId: data.userId,
  name: data.name,
  ...(typeof data.title === "string" && data.title.trim() ? { title: data.title.trim() } : {}),
  description: data.description,
  createdAt: data.createdAt?.toDate() || new Date(),
  updatedAt: data.updatedAt?.toDate() || new Date(),
});

export const listSpeeches = async (userId: string): Promise<Speech[]> => {
  const q = query(
    collection(db, SPEECH_COLLECTION),
    where("userId", "==", userId),
    orderBy("createdAt", "asc"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => toSpeech(d.id, d.data()));
};

export const createSpeech = async (
  userId: string,
  name: string,
  description?: string,
  title?: string,
): Promise<Speech> => {
  const now = Timestamp.now();
  const titleField = title?.trim() ? { title: title.trim() } : {};
  const ref = await addDoc(collection(db, SPEECH_COLLECTION), {
    userId,
    name,
    ...titleField,
    description: description ?? "",
    createdAt: now,
    updatedAt: now,
  });
  return {
    id: ref.id,
    userId,
    name,
    ...titleField,
    description: description ?? "",
    createdAt: now.toDate(),
    updatedAt: now.toDate(),
  };
};

export const renameSpeech = async (
  speechId: string,
  name: string,
): Promise<void> => {
  await updateDoc(doc(db, SPEECH_COLLECTION, speechId), {
    name,
    updatedAt: Timestamp.now(),
  });
};

// An empty title clears it, so the version name is shown again.
export const updateSpeechTitle = async (
  speechId: string,
  title: string,
): Promise<void> => {
  await updateDoc(doc(db, SPEECH_COLLECTION, speechId), {
    title: title.trim(),
    updatedAt: Timestamp.now(),
  });
};

// Delete a speech AND all its sentences
export const deleteSpeech = async (
  userId: string,
  speechId: string,
): Promise<void> => {
  const sentenceQ = query(
    collection(db, SENTENCE_COLLECTION),
    where("userId", "==", userId),
    where("speechId", "==", speechId),
  );
  const sentenceSnap = await getDocs(sentenceQ);

  // Keep the last set of sentences, the speech, and its default setting atomic.
  const remaining = [...sentenceSnap.docs];
  while (remaining.length > 498) {
    const batch = writeBatch(db);
    remaining.splice(0, 500).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }

  await runTransaction(db, async (transaction) => {
    const ref = preferencesRef(userId);
    const preferences = await transaction.get(ref);
    remaining.forEach((d) => transaction.delete(d.ref));
    if (preferences.data()?.defaultSpeechId === speechId) {
      transaction.update(ref, { defaultSpeechId: null });
    }
    transaction.delete(doc(db, SPEECH_COLLECTION, speechId));
  });

  try {
    const { deleteSpeechDemos } = await import("./speechDemoStorage");
    await deleteSpeechDemos(userId, speechId);
  } catch (error) {
    logger.warn("Could not remove stored speech demos", error);
  }
};

// Duplicate a speech: create a new speech and copy all sentences (preserving order)
export const duplicateSpeech = async (
  userId: string,
  sourceSpeechId: string,
  newName: string,
  title?: string,
): Promise<Speech> => {
  const newSpeech = await createSpeech(userId, newName, undefined, title);

  const sentenceQ = query(
    collection(db, SENTENCE_COLLECTION),
    where("userId", "==", userId),
    where("speechId", "==", sourceSpeechId),
    orderBy("order", "asc"),
  );
  const snap = await getDocs(sentenceQ);
  if (snap.empty) return newSpeech;

  const now = Timestamp.now();
  const BATCH_SIZE = 500;
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    docs.slice(i, i + BATCH_SIZE).forEach((d, idx) => {
      const data = d.data();
      const newRef = doc(collection(db, SENTENCE_COLLECTION));
      batch.set(newRef, {
        english: data.english,
        chinese: data.chinese,
        userId,
        speechId: newSpeech.id,
        order: i + idx,
        createdAt: now,
        updatedAt: now,
      });
    });
    await batch.commit();
  }

  return newSpeech;
};

// One-time migration: if user has sentences without speechId, create a default
// speech and assign all of them to it. Returns the user's speech list after.
export const ensureSpeechesAndMigrate = async (
  userId: string,
): Promise<Speech[]> => {
  const existing = await listSpeeches(userId);

  // Find any sentences without a speechId for this user
  const legacySnap = await getDocs(userSentences(userId));
  const legacyDocs = legacySnap.docs.filter((d) => !d.data().speechId);

  if (legacyDocs.length === 0) {
    if (existing.length > 0) return existing;
    // No legacy sentences and no speeches yet: create empty default speech.
    const fresh = await createSpeech(userId, DEFAULT_SPEECH_NAME);
    return [fresh];
  }

  // Reuse an existing speech (named default) or create one.
  const target =
    existing.find((s) => s.name === DEFAULT_SPEECH_NAME) ||
    existing[0] ||
    (await createSpeech(userId, DEFAULT_SPEECH_NAME));

  const now = Timestamp.now();
  const BATCH_SIZE = 500;
  for (let i = 0; i < legacyDocs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    legacyDocs.slice(i, i + BATCH_SIZE).forEach((d) => {
      batch.update(d.ref, { speechId: target.id, updatedAt: now });
    });
    await batch.commit();
  }

  // Re-list to include any newly created default speech.
  return existing.length > 0 ? existing : [target];
};
