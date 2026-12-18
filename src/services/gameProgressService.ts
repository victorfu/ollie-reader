import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  updateDoc,
  runTransaction,
  deleteField,
  serverTimestamp,
  Timestamp,
  type Transaction,
} from "../utils/firestore";
import { db } from "../utils/firebaseUtil";
import type { PlayerProgress, Stage } from "../types/game";
import { computeDailyBonus, type DailyBonusResult } from "./economyService";
import { adventureTokenReward } from "./gameReplayReward";

// Firestore 文件路徑
const GAME_PROGRESS_PATH = "gameProgress";
const DAILY_CLAIM_CLOCK_FIELD = "dailyClaimServerClock";
const ADVENTURE_SETTLEMENT_RECEIPTS_FIELD = "adventureSettlementReceipts";
const MAX_ADVENTURE_SETTLEMENT_RECEIPTS = 128;
const TAIPEI_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
export const GAME_PROGRESS_RESET_CONFLICT = "GAME_PROGRESS_RESET_CONFLICT";

export class GameProgressResetConflictError extends Error {
  readonly code = GAME_PROGRESS_RESET_CONFLICT;

  constructor() {
    super("Game progress was reset in another tab.");
    this.name = "GameProgressResetConflictError";
  }
}

export function isGameProgressResetConflictError(
  error: unknown,
): error is GameProgressResetConflictError {
  return (
    error instanceof GameProgressResetConflictError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === GAME_PROGRESS_RESET_CONFLICT)
  );
}

function legacySpiritFieldDeletes() {
  return {
    unlockedSpiritIds: deleteField(),
    evolvedSpiritIds: deleteField(),
    elementProgress: deleteField(),
  };
}

// 預設玩家進度
export const DEFAULT_PLAYER_PROGRESS: Omit<
  PlayerProgress,
  "odl" | "createdAt" | "updatedAt"
> = {
  level: 1,
  exp: 0,
  expToNextLevel: 100,
  currentStageIndex: 0,
  totalQuizCompleted: 0,
  totalBossDefeated: 0,
  highestCombo: 0,
  resetVersion: 0,
  // 經濟系統
  // 保留既有欄位名稱以相容舊存檔；UI 中統一稱為「扭蛋代幣」
  coins: 0,
  streakDays: 0,
  lastLoginDate: "",
  lastDailyClaimDate: "",
};

// 關卡定義
export const STAGES: Stage[] = [
  {
    id: "stage-1",
    name: "草原入口",
    stageNumber: 1,
    isBoss: false,
    requiredLevel: 1,
    rewardExp: 50,
    questionCount: 5,
  },
  {
    id: "stage-2",
    name: "森林小徑",
    stageNumber: 2,
    isBoss: false,
    requiredLevel: 1,
    rewardExp: 60,
    questionCount: 5,
  },
  {
    id: "stage-3",
    name: "神秘池塘",
    stageNumber: 3,
    isBoss: false,
    requiredLevel: 2,
    rewardExp: 70,
    questionCount: 5,
  },
  {
    id: "boss-1",
    name: "守護者之戰",
    stageNumber: 4,
    isBoss: true,
    requiredLevel: 2,
    rewardExp: 150,
    bossHp: 5,
    questionCount: 5,
  },
  {
    id: "stage-4",
    name: "雷電山谷",
    stageNumber: 5,
    isBoss: false,
    requiredLevel: 3,
    rewardExp: 80,
    questionCount: 5,
  },
  {
    id: "stage-5",
    name: "花園迷宮",
    stageNumber: 6,
    isBoss: false,
    requiredLevel: 3,
    rewardExp: 90,
    questionCount: 5,
  },
  {
    id: "boss-2",
    name: "冰霜挑戰",
    stageNumber: 7,
    isBoss: true,
    requiredLevel: 4,
    rewardExp: 200,
    bossHp: 8,
    questionCount: 8,
  },
  {
    id: "stage-6",
    name: "火焰試煉",
    stageNumber: 8,
    isBoss: false,
    requiredLevel: 5,
    rewardExp: 100,
    questionCount: 5,
  },
  {
    id: "boss-3",
    name: "鳳凰之巔",
    stageNumber: 9,
    isBoss: true,
    requiredLevel: 6,
    rewardExp: 300,
    bossHp: 10,
    questionCount: 10,
  },
  {
    id: "boss-4",
    name: "雷龍覺醒",
    stageNumber: 10,
    isBoss: true,
    requiredLevel: 8,
    rewardExp: 500,
    bossHp: 12,
    questionCount: 12,
  },
  {
    id: "stage-7",
    name: "星空之路",
    stageNumber: 11,
    isBoss: false,
    requiredLevel: 9,
    rewardExp: 110,
    questionCount: 5,
  },
  {
    id: "stage-8",
    name: "大地迴廊",
    stageNumber: 12,
    isBoss: false,
    requiredLevel: 9,
    rewardExp: 120,
    questionCount: 5,
  },
  {
    id: "boss-5",
    name: "風暴之巔",
    stageNumber: 13,
    isBoss: true,
    requiredLevel: 10,
    rewardExp: 600,
    bossHp: 15,
    questionCount: 15,
  },

  // ===== 第二章「雲頂星夢國」=====
  {
    id: "stage-9",
    name: "棉花糖雲海",
    stageNumber: 14,
    isBoss: false,
    requiredLevel: 10,
    rewardExp: 300,
    rewardCoins: 30,
    questionCount: 5,
    chapterId: "ch2",
    questionKinds: ["meaning", "listen"],
  },
  {
    id: "stage-10",
    name: "星光糖果街",
    stageNumber: 15,
    isBoss: false,
    requiredLevel: 10,
    rewardExp: 340,
    rewardCoins: 30,
    questionCount: 5,
    chapterId: "ch2",
    questionKinds: ["meaning", "emoji"],
  },
  {
    id: "stage-11",
    name: "彩虹布丁橋",
    stageNumber: 16,
    isBoss: false,
    requiredLevel: 10,
    rewardExp: 380,
    rewardCoins: 35,
    questionCount: 5,
    chapterId: "ch2",
    questionKinds: ["listen", "emoji"],
  },
  {
    id: "boss-6",
    name: "棉花糖守衛",
    stageNumber: 17,
    isBoss: true,
    requiredLevel: 11,
    rewardExp: 800,
    rewardCoins: 60,
    bossHp: 5,
    questionCount: 8,
    chapterId: "ch2",
    questionKinds: ["listen", "meaning"],
  },
  {
    id: "stage-12",
    name: "巧克力瀑布",
    stageNumber: 18,
    isBoss: false,
    requiredLevel: 11,
    rewardExp: 420,
    rewardCoins: 35,
    questionCount: 5,
    chapterId: "ch2",
    questionKinds: ["reverse"],
  },
  {
    id: "stage-13",
    name: "夢境旋轉木馬",
    stageNumber: 19,
    isBoss: false,
    requiredLevel: 12,
    rewardExp: 460,
    rewardCoins: 40,
    questionCount: 5,
    chapterId: "ch2",
    questionKinds: ["spell"],
  },
  {
    id: "boss-7",
    name: "焦糖魔術師",
    stageNumber: 20,
    isBoss: true,
    requiredLevel: 12,
    rewardExp: 900,
    rewardCoins: 70,
    bossHp: 7,
    questionCount: 10,
    chapterId: "ch2",
    questionKinds: ["reverse", "spell"],
  },
  {
    id: "stage-14",
    name: "月光棉花田",
    stageNumber: 21,
    isBoss: false,
    requiredLevel: 13,
    rewardExp: 500,
    rewardCoins: 40,
    questionCount: 6,
    chapterId: "ch2",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell"],
  },
  {
    id: "stage-15",
    name: "星塵摩天輪",
    stageNumber: 22,
    isBoss: false,
    requiredLevel: 13,
    rewardExp: 540,
    rewardCoins: 45,
    questionCount: 6,
    chapterId: "ch2",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell"],
  },
  {
    id: "boss-8",
    name: "星夢女王",
    stageNumber: 23,
    isBoss: true,
    requiredLevel: 14,
    rewardExp: 1400,
    rewardCoins: 120,
    bossHp: 9,
    questionCount: 12,
    chapterId: "ch2",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell"],
  },

  // ===== 第三章「珊瑚海底王國」=====
  {
    id: "stage-16",
    name: "珊瑚礁淺灘",
    stageNumber: 24,
    isBoss: false,
    requiredLevel: 14,
    rewardExp: 600,
    rewardCoins: 45,
    questionCount: 6,
    chapterId: "ch3",
    questionKinds: ["cloze", "meaning"],
  },
  {
    id: "stage-17",
    name: "水母燈籠街",
    stageNumber: 25,
    isBoss: false,
    requiredLevel: 14,
    rewardExp: 640,
    rewardCoins: 45,
    questionCount: 6,
    chapterId: "ch3",
    questionKinds: ["emoji", "reverse"],
  },
  {
    id: "stage-18",
    name: "海龜驛站",
    stageNumber: 26,
    isBoss: false,
    requiredLevel: 15,
    rewardExp: 680,
    rewardCoins: 50,
    questionCount: 6,
    chapterId: "ch3",
    questionKinds: ["cloze", "listen"],
  },
  {
    id: "boss-9",
    name: "章魚守門人",
    stageNumber: 27,
    isBoss: true,
    requiredLevel: 15,
    rewardExp: 1600,
    rewardCoins: 90,
    bossHp: 6,
    questionCount: 9,
    chapterId: "ch3",
    questionKinds: ["cloze", "listen"],
  },
  {
    id: "stage-19",
    name: "沉船寶藏",
    stageNumber: 28,
    isBoss: false,
    requiredLevel: 16,
    rewardExp: 720,
    rewardCoins: 50,
    questionCount: 6,
    chapterId: "ch3",
    questionKinds: ["reverse", "spell"],
  },
  {
    id: "stage-20",
    name: "珍珠貝殼宮",
    stageNumber: 29,
    isBoss: false,
    requiredLevel: 16,
    rewardExp: 760,
    rewardCoins: 55,
    questionCount: 6,
    chapterId: "ch3",
    questionKinds: ["cloze", "spell"],
  },
  {
    id: "boss-10",
    name: "鯊魚船長",
    stageNumber: 30,
    isBoss: true,
    requiredLevel: 17,
    rewardExp: 2000,
    rewardCoins: 120,
    bossHp: 8,
    questionCount: 11,
    chapterId: "ch3",
    questionKinds: ["cloze", "spell", "emoji"],
  },
  {
    id: "stage-21",
    name: "深海螢光森林",
    stageNumber: 31,
    isBoss: false,
    requiredLevel: 17,
    rewardExp: 820,
    rewardCoins: 55,
    questionCount: 7,
    chapterId: "ch3",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze"],
  },
  {
    id: "stage-22",
    name: "海底火山",
    stageNumber: 32,
    isBoss: false,
    requiredLevel: 18,
    rewardExp: 880,
    rewardCoins: 60,
    questionCount: 7,
    chapterId: "ch3",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze"],
  },
  {
    id: "boss-11",
    name: "深海鯨王",
    stageNumber: 33,
    isBoss: true,
    requiredLevel: 19,
    rewardExp: 2400,
    rewardCoins: 160,
    bossHp: 10,
    questionCount: 13,
    chapterId: "ch3",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze"],
  },
  // ===== 第四章「魔法星辰學院」 =====
  {
    id: "stage-23",
    name: "魔法學院大門",
    stageNumber: 34,
    isBoss: false,
    requiredLevel: 19,
    rewardExp: 950,
    rewardCoins: 60,
    questionCount: 6,
    chapterId: "ch4",
    questionKinds: ["dictation", "listen"],
  },
  {
    id: "stage-24",
    name: "會說話的圖書館",
    stageNumber: 35,
    isBoss: false,
    requiredLevel: 19,
    rewardExp: 1000,
    rewardCoins: 60,
    questionCount: 6,
    chapterId: "ch4",
    questionKinds: ["synonym", "meaning"],
  },
  {
    id: "stage-25",
    name: "漂浮樓梯",
    stageNumber: 36,
    isBoss: false,
    requiredLevel: 20,
    rewardExp: 1050,
    rewardCoins: 65,
    questionCount: 6,
    chapterId: "ch4",
    questionKinds: ["dictation", "cloze"],
  },
  {
    id: "boss-12",
    name: "圖書館幽靈",
    stageNumber: 37,
    isBoss: true,
    requiredLevel: 20,
    rewardExp: 2800,
    rewardCoins: 130,
    bossHp: 7,
    questionCount: 10,
    chapterId: "ch4",
    questionKinds: ["synonym", "dictation"],
  },
  {
    id: "stage-26",
    name: "魔藥教室",
    stageNumber: 38,
    isBoss: false,
    requiredLevel: 21,
    rewardExp: 1100,
    rewardCoins: 65,
    questionCount: 7,
    chapterId: "ch4",
    questionKinds: ["synonym", "reverse"],
  },
  {
    id: "stage-27",
    name: "星象觀測塔",
    stageNumber: 39,
    isBoss: false,
    requiredLevel: 21,
    rewardExp: 1150,
    rewardCoins: 70,
    questionCount: 7,
    chapterId: "ch4",
    questionKinds: ["dictation", "spell", "emoji"],
  },
  {
    id: "boss-13",
    name: "貓頭鷹教授",
    stageNumber: 40,
    isBoss: true,
    requiredLevel: 22,
    rewardExp: 3200,
    rewardCoins: 150,
    bossHp: 9,
    questionCount: 12,
    chapterId: "ch4",
    questionKinds: ["synonym", "cloze", "dictation"],
  },
  {
    id: "stage-28",
    name: "禁忌森林",
    stageNumber: 41,
    isBoss: false,
    requiredLevel: 22,
    rewardExp: 1250,
    rewardCoins: 70,
    questionCount: 7,
    chapterId: "ch4",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym"],
  },
  {
    id: "stage-29",
    name: "時光鐘塔",
    stageNumber: 42,
    isBoss: false,
    requiredLevel: 23,
    rewardExp: 1300,
    rewardCoins: 75,
    questionCount: 8,
    chapterId: "ch4",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym"],
  },
  {
    id: "boss-14",
    name: "星辰魔龍",
    stageNumber: 43,
    isBoss: true,
    requiredLevel: 24,
    rewardExp: 3600,
    rewardCoins: 180,
    bossHp: 11,
    questionCount: 14,
    chapterId: "ch4",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym"],
  },

  // ===== 第五章「極光冰雪王國」 =====
  {
    id: "stage-30",
    name: "雪花小鎮",
    stageNumber: 44,
    isBoss: false,
    requiredLevel: 24,
    rewardExp: 1400,
    rewardCoins: 80,
    questionCount: 7,
    chapterId: "ch5",
    questionKinds: ["pos", "meaning"],
  },
  {
    id: "stage-31",
    name: "冰晶溜冰場",
    stageNumber: 45,
    isBoss: false,
    requiredLevel: 24,
    rewardExp: 1450,
    rewardCoins: 80,
    questionCount: 7,
    chapterId: "ch5",
    questionKinds: ["order", "cloze"],
  },
  {
    id: "stage-32",
    name: "企鵝郵局",
    stageNumber: 46,
    isBoss: false,
    requiredLevel: 25,
    rewardExp: 1500,
    rewardCoins: 85,
    questionCount: 7,
    chapterId: "ch5",
    questionKinds: ["pos", "synonym"],
  },
  {
    id: "boss-15",
    name: "雪人巨像",
    stageNumber: 47,
    isBoss: true,
    requiredLevel: 25,
    rewardExp: 4000,
    rewardCoins: 200,
    bossHp: 8,
    questionCount: 11,
    chapterId: "ch5",
    questionKinds: ["pos", "order"],
  },
  {
    id: "stage-33",
    name: "極光山谷",
    stageNumber: 48,
    isBoss: false,
    requiredLevel: 26,
    rewardExp: 1550,
    rewardCoins: 85,
    questionCount: 7,
    chapterId: "ch5",
    questionKinds: ["order", "dictation"],
  },
  {
    id: "stage-34",
    name: "冰屋村落",
    stageNumber: 49,
    isBoss: false,
    requiredLevel: 26,
    rewardExp: 1600,
    rewardCoins: 90,
    questionCount: 7,
    chapterId: "ch5",
    questionKinds: ["pos", "spell", "listen"],
  },
  {
    id: "boss-16",
    name: "北極熊騎士",
    stageNumber: 50,
    isBoss: true,
    requiredLevel: 27,
    rewardExp: 4400,
    rewardCoins: 220,
    bossHp: 10,
    questionCount: 13,
    chapterId: "ch5",
    questionKinds: ["order", "pos", "synonym"],
  },
  {
    id: "stage-35",
    name: "雪橇大道",
    stageNumber: 51,
    isBoss: false,
    requiredLevel: 27,
    rewardExp: 1700,
    rewardCoins: 90,
    questionCount: 8,
    chapterId: "ch5",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order"],
  },
  {
    id: "stage-36",
    name: "冰河裂谷",
    stageNumber: 52,
    isBoss: false,
    requiredLevel: 28,
    rewardExp: 1750,
    rewardCoins: 95,
    questionCount: 8,
    chapterId: "ch5",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order"],
  },
  {
    id: "boss-17",
    name: "冰晶女王",
    stageNumber: 53,
    isBoss: true,
    requiredLevel: 29,
    rewardExp: 4800,
    rewardCoins: 240,
    bossHp: 12,
    questionCount: 15,
    chapterId: "ch5",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order"],
  },

  // ===== 第六章「恐龍火山島」 =====
  {
    id: "stage-37",
    name: "蕨類叢林",
    stageNumber: 54,
    isBoss: false,
    requiredLevel: 29,
    rewardExp: 1850,
    rewardCoins: 100,
    questionCount: 7,
    chapterId: "ch6",
    questionKinds: ["typing", "meaning"],
  },
  {
    id: "stage-38",
    name: "恐龍蛋巢",
    stageNumber: 55,
    isBoss: false,
    requiredLevel: 29,
    rewardExp: 1900,
    rewardCoins: 100,
    questionCount: 7,
    chapterId: "ch6",
    questionKinds: ["listenCloze", "emoji"],
  },
  {
    id: "stage-39",
    name: "化石峽谷",
    stageNumber: 56,
    isBoss: false,
    requiredLevel: 30,
    rewardExp: 1950,
    rewardCoins: 105,
    questionCount: 7,
    chapterId: "ch6",
    questionKinds: ["typing", "synonym"],
  },
  {
    id: "boss-18",
    name: "長頸龍守衛",
    stageNumber: 57,
    isBoss: true,
    requiredLevel: 30,
    rewardExp: 5200,
    rewardCoins: 260,
    bossHp: 9,
    questionCount: 12,
    chapterId: "ch6",
    questionKinds: ["typing", "listenCloze"],
  },
  {
    id: "stage-40",
    name: "翼龍懸崖",
    stageNumber: 58,
    isBoss: false,
    requiredLevel: 31,
    rewardExp: 2000,
    rewardCoins: 105,
    questionCount: 8,
    chapterId: "ch6",
    questionKinds: ["listenCloze", "order"],
  },
  {
    id: "stage-41",
    name: "岩漿河",
    stageNumber: 59,
    isBoss: false,
    requiredLevel: 31,
    rewardExp: 2050,
    rewardCoins: 110,
    questionCount: 8,
    chapterId: "ch6",
    questionKinds: ["typing", "pos", "dictation"],
  },
  {
    id: "boss-19",
    name: "暴龍首領",
    stageNumber: 60,
    isBoss: true,
    requiredLevel: 32,
    rewardExp: 5600,
    rewardCoins: 280,
    bossHp: 11,
    questionCount: 14,
    chapterId: "ch6",
    questionKinds: ["listenCloze", "typing", "cloze"],
  },
  {
    id: "stage-42",
    name: "沸騰溫泉",
    stageNumber: 61,
    isBoss: false,
    requiredLevel: 32,
    rewardExp: 2150,
    rewardCoins: 110,
    questionCount: 8,
    chapterId: "ch6",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "stage-43",
    name: "遠古神殿",
    stageNumber: 62,
    isBoss: false,
    requiredLevel: 33,
    rewardExp: 2200,
    rewardCoins: 115,
    questionCount: 8,
    chapterId: "ch6",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "boss-20",
    name: "火山熔岩龍",
    stageNumber: 63,
    isBoss: true,
    requiredLevel: 34,
    rewardExp: 6000,
    rewardCoins: 300,
    bossHp: 13,
    questionCount: 16,
    chapterId: "ch6",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },

  // ===== 第七章「銀河終點站」 =====
  {
    id: "stage-44",
    name: "發射基地",
    stageNumber: 64,
    isBoss: false,
    requiredLevel: 34,
    rewardExp: 2300,
    rewardCoins: 120,
    questionCount: 8,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "dictation", "typing"],
  },
  {
    id: "stage-45",
    name: "月球漫步",
    stageNumber: 65,
    isBoss: false,
    requiredLevel: 34,
    rewardExp: 2350,
    rewardCoins: 120,
    questionCount: 8,
    chapterId: "ch7",
    questionKinds: ["synonym", "pos", "order", "emoji"],
  },
  {
    id: "boss-21",
    name: "外星艦長",
    stageNumber: 66,
    isBoss: true,
    requiredLevel: 35,
    rewardExp: 6400,
    rewardCoins: 320,
    bossHp: 10,
    questionCount: 14,
    chapterId: "ch7",
    questionKinds: ["listen", "dictation", "listenCloze"],
    bossPhases: [
      ["listen", "dictation", "listenCloze"],
      ["spell", "typing", "order"],
    ],
    bossShield: true,
  },
  {
    id: "stage-46",
    name: "隕石帶",
    stageNumber: 67,
    isBoss: false,
    requiredLevel: 35,
    rewardExp: 2400,
    rewardCoins: 125,
    questionCount: 8,
    chapterId: "ch7",
    questionKinds: ["cloze", "listenCloze", "reverse", "spell"],
  },
  {
    id: "stage-47",
    name: "外星市集",
    stageNumber: 68,
    isBoss: false,
    requiredLevel: 36,
    rewardExp: 2450,
    rewardCoins: 125,
    questionCount: 8,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "boss-22",
    name: "機械巨人",
    stageNumber: 69,
    isBoss: true,
    requiredLevel: 36,
    rewardExp: 6800,
    rewardCoins: 340,
    bossHp: 12,
    questionCount: 16,
    chapterId: "ch7",
    questionKinds: ["synonym", "pos", "meaning"],
    bossPhases: [
      ["synonym", "pos", "meaning"],
      ["cloze", "listenCloze", "typing"],
    ],
    bossShield: true,
  },
  {
    id: "stage-48",
    name: "黑洞邊緣",
    stageNumber: 70,
    isBoss: false,
    requiredLevel: 37,
    rewardExp: 2550,
    rewardCoins: 130,
    questionCount: 9,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "stage-49",
    name: "星雲花園",
    stageNumber: 71,
    isBoss: false,
    requiredLevel: 37,
    rewardExp: 2600,
    rewardCoins: 130,
    questionCount: 9,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "boss-23",
    name: "黑洞吞噬者",
    stageNumber: 72,
    isBoss: true,
    requiredLevel: 38,
    rewardExp: 7200,
    rewardCoins: 360,
    bossHp: 12,
    questionCount: 16,
    chapterId: "ch7",
    questionKinds: ["order", "dictation", "emoji"],
    bossPhases: [
      ["order", "dictation", "emoji"],
      ["typing", "synonym", "listenCloze"],
    ],
    bossShield: true,
  },
  {
    id: "stage-50",
    name: "時空迴廊",
    stageNumber: 73,
    isBoss: false,
    requiredLevel: 38,
    rewardExp: 2700,
    rewardCoins: 135,
    questionCount: 9,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "stage-51",
    name: "銀河大道",
    stageNumber: 74,
    isBoss: false,
    requiredLevel: 39,
    rewardExp: 2750,
    rewardCoins: 135,
    questionCount: 9,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji", "spell", "cloze", "dictation", "synonym", "pos", "order", "typing", "listenCloze"],
  },
  {
    id: "boss-24",
    name: "宇宙之王",
    stageNumber: 75,
    isBoss: true,
    requiredLevel: 39,
    rewardExp: 8000,
    rewardCoins: 400,
    bossHp: 15,
    questionCount: 19,
    chapterId: "ch7",
    questionKinds: ["meaning", "listen", "reverse", "emoji"],
    bossPhases: [
      ["meaning", "listen", "reverse", "emoji"],
      ["spell", "dictation", "cloze", "synonym"],
      ["pos", "order", "typing", "listenCloze"],
    ],
    bossShield: true,
  },
];

// 等級經驗值表（升到該等級所需總經驗）
export const LEVEL_EXP_TABLE: number[] = [
  0, // Level 1 (起始)
  100, // Level 2
  250, // Level 3
  450, // Level 4
  700, // Level 5
  1000, // Level 6
  1400, // Level 7
  1900, // Level 8
  2500, // Level 9
  3200, // Level 10
  4000, // Level 11
  5000, // Level 12
  6200, // Level 13
  7600, // Level 14
  9200, // Level 15
  11000, // Level 16
  13000, // Level 17
  15200, // Level 18
  17600, // Level 19
  20200, // Level 20
  23000, // Level 21
  26000, // Level 22
  29200, // Level 23
  32600, // Level 24
  36200, // Level 25
  40000, // Level 26
  44000, // Level 27
  48400, // Level 28
  53200, // Level 29
  58400, // Level 30
  64000, // Level 31
  70000, // Level 32
  76500, // Level 33
  83500, // Level 34
  91000, // Level 35
  99000, // Level 36
  107500, // Level 37
  116500, // Level 38
  126000, // Level 39
  136000, // Level 40 (最高)
];

function timestampMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    typeof value === "object" &&
    value !== null &&
    "toMillis" in value &&
    typeof value.toMillis === "function"
  ) {
    const millis = value.toMillis();
    return typeof millis === "number" && Number.isFinite(millis)
      ? millis
      : null;
  }
  return null;
}

function progressFromData(
  uid: string,
  data: Record<string, unknown>,
): PlayerProgress {
  // Only remove migration/server-only fields from a copy. Firestore snapshots
  // are treated as immutable by callers and may be shared by the SDK cache.
  const clean = { ...data };
  delete clean.unlockedSpiritIds;
  delete clean.evolvedSpiritIds;
  delete clean.elementProgress;
  delete clean[DAILY_CLAIM_CLOCK_FIELD];
  delete clean[ADVENTURE_SETTLEMENT_RECEIPTS_FIELD];

  const merged = {
    ...DEFAULT_PLAYER_PROGRESS,
    ...clean,
    odl: typeof clean.odl === "string" ? clean.odl : uid,
    createdAt: timestampMillis(clean.createdAt) ?? clean.createdAt,
    updatedAt: timestampMillis(clean.updatedAt) ?? clean.updatedAt,
  } as PlayerProgress;
  merged.coins = parseStoredTokenBalance(merged.coins);

  // Repair legacy saves whose level was capped below the current table.
  const recomputed = calculateLevelUp(merged.level, merged.exp, 0);
  merged.level = recomputed.newLevel;
  merged.expToNextLevel = recomputed.expToNextLevel;
  return merged;
}

/**
 * 獲取玩家遊戲進度
 */
export async function fetchProgress(
  uid: string,
): Promise<PlayerProgress | null> {
  try {
    const docRef = doc(db, GAME_PROGRESS_PATH, uid);
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      return progressFromData(uid, docSnap.data());
    }
    return null;
  } catch (error) {
    console.error("Error fetching game progress:", error);
    throw error;
  }
}

/**
 * 即時監聽扭蛋代幣餘額；還沒有存檔時為 0。回傳取消監聽的函式。
 */
export function subscribeTokenBalance(
  uid: string,
  onBalance: (balance: number) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, GAME_PROGRESS_PATH, uid),
    (docSnap) => {
      onBalance(docSnap.exists() ? parseStoredTokenBalance(docSnap.data().coins) : 0);
    },
    onError,
  );
}

/**
 * 建立新玩家進度
 */
export async function createProgress(uid: string): Promise<PlayerProgress> {
  try {
    const now = Date.now();
    const newProgress: PlayerProgress = {
      ...DEFAULT_PLAYER_PROGRESS,
      odl: uid,
      createdAt: now,
      updatedAt: now,
    };

    const docRef = doc(db, GAME_PROGRESS_PATH, uid);
    return await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(docRef);
      if (snapshot.exists()) {
        return progressFromData(uid, snapshot.data());
      }

      transaction.set(docRef, {
        ...newProgress,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return newProgress;
    });
  } catch (error) {
    console.error("Error creating game progress:", error);
    throw error;
  }
}

/**
 * 獲取或建立玩家進度
 */
export async function getOrCreateProgress(
  uid: string,
): Promise<PlayerProgress> {
  // Keep the cache-friendly read path for an existing offline player. If the
  // document appears absent, createProgress performs a second existence check
  // and the conditional create in one transaction. A delayed unconditional
  // set from another tab can therefore never erase rewards.
  const existing = await fetchProgress(uid);
  if (existing) return existing;
  return createProgress(uid);
}

/**
 * 更新玩家進度
 */
export async function saveProgress(
  uid: string,
  data: Partial<Omit<PlayerProgress, "odl" | "createdAt" | "updatedAt">>,
): Promise<void> {
  try {
    const docRef = doc(db, GAME_PROGRESS_PATH, uid);
    await updateDoc(docRef, {
      ...data,
      ...legacySpiritFieldDeletes(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Error saving game progress:", error);
    throw error;
  }
}

/**
 * 冒險結算必須描述「本輪增量」，不能傳 caller 預先算好的絕對 progress。
 * Firestore retry 時會用最新 snapshot 重算等級、關卡與統計，避免另一分頁
 * 已完成的進度被 stale data 蓋回去。
 *
 * `coins` 是舊存檔沿用的欄位名稱。同一筆 Firestore transaction 會驗證
 * 重設版本並從最新餘額加值，避免覆蓋另一分頁的抽卡扣款或復活舊進度。
 * 最近 128 筆 settlement receipt 也保存在同一份既有 progress 文件，讓
 * ambiguous retry 保持冪等而不需要新的 Firestore path/rules 或無限成長。
 */
export type AdventureSettlement =
  | {
      settlementId: string;
      outcome: "victory";
      stageIndex: number;
      expGained: number;
      maxCombo: number;
      bossDefeated: boolean;
      /**
       * tokensGained 當中屬於過關代幣的部分（其餘是答題累積）。
       * 重玩已通關的關卡時兩者折扣不同，見 gameReplayReward。
       */
      clearTokens?: number;
    }
  | {
      settlementId: string;
      outcome: "defeat";
      /** 打輸的是哪一關；有給才能判斷是不是重玩（重玩的答題代幣減半） */
      stageIndex?: number;
    };

export interface AdventureSettlementResult {
  tokenBalance: number;
  progress: Pick<
    PlayerProgress,
    | "level"
    | "exp"
    | "expToNextLevel"
    | "currentStageIndex"
    | "totalQuizCompleted"
    | "highestCombo"
    | "totalBossDefeated"
    | "resetVersion"
    | "coins"
  >;
  didLevelUp: boolean;
  isNewHighScore: boolean;
  /** 這次結算實際入帳的代幣（重玩已通關的關卡會比請求的少） */
  tokensAwarded: number;
  /** 這一關在本次結算前就已經通關（由 transaction 內的存檔判定） */
  isReplay: boolean;
}

function storedProgressNumber(
  value: unknown,
  fallback: number,
  minimum = 0,
): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum
    ? value
    : fallback;
}

function settlementProgressFromData(
  data: Record<string, unknown>,
): AdventureSettlementResult["progress"] {
  const currentLevel = Math.min(
    storedProgressNumber(data.level, 1, 1),
    LEVEL_EXP_TABLE.length,
  );
  const currentExp = storedProgressNumber(data.exp, 0);
  const levelResult = calculateLevelUp(currentLevel, currentExp, 0);
  const coins = parseStoredTokenBalance(data.coins);
  return {
    level: levelResult.newLevel,
    exp: levelResult.newExp,
    expToNextLevel: levelResult.expToNextLevel,
    currentStageIndex: storedProgressNumber(data.currentStageIndex, 0),
    totalQuizCompleted: storedProgressNumber(data.totalQuizCompleted, 0),
    highestCombo: storedProgressNumber(data.highestCombo, 0),
    totalBossDefeated: storedProgressNumber(data.totalBossDefeated, 0),
    resetVersion: parseStoredTokenBalance(data.resetVersion),
    coins,
  };
}

interface StoredAdventureSettlementReceipt {
  settlementId: string;
  resetVersion: number;
  didLevelUp: boolean;
  isNewHighScore: boolean;
  /** 舊收據沒有這兩欄：重送時退回「請求的金額、非重玩」 */
  tokensAwarded?: number;
  isReplay?: boolean;
}

function parseAdventureSettlementReceipts(
  value: unknown,
): StoredAdventureSettlementReceipt[] {
  if (!Array.isArray(value)) return [];

  const receipts: StoredAdventureSettlementReceipt[] = [];
  const seen = new Set<string>();
  // Read newest-to-oldest so a dirty duplicate cannot shadow the most recent
  // committed receipt, then restore chronological order for bounded writes.
  for (let index = value.length - 1; index >= 0; index -= 1) {
    const item = value[index];
    if (!item || typeof item !== "object") continue;
    const data = item as Record<string, unknown>;
    const settlementId = data.settlementId;
    if (
      typeof settlementId !== "string" ||
      !settlementId ||
      settlementId.length > 128 ||
      settlementId.includes("/") ||
      seen.has(settlementId)
    ) {
      continue;
    }
    const resetVersion = data.resetVersion;
    if (
      typeof resetVersion !== "number" ||
      !Number.isSafeInteger(resetVersion) ||
      resetVersion < 0
    ) {
      continue;
    }
    seen.add(settlementId);
    receipts.push({
      settlementId,
      resetVersion,
      didLevelUp: data.didLevelUp === true,
      isNewHighScore: data.isNewHighScore === true,
      ...(typeof data.tokensAwarded === "number" &&
      Number.isSafeInteger(data.tokensAwarded) &&
      data.tokensAwarded >= 0
        ? { tokensAwarded: data.tokensAwarded }
        : {}),
      ...(typeof data.isReplay === "boolean"
        ? { isReplay: data.isReplay }
        : {}),
    });
  }
  return receipts.reverse();
}

export async function saveProgressWithTokenReward(
  uid: string,
  settlement: AdventureSettlement,
  tokensGained: number,
  expectedResetVersion: number,
): Promise<AdventureSettlementResult> {
  if (
    !settlement.settlementId ||
    settlement.settlementId.length > 128 ||
    settlement.settlementId.includes("/")
  ) {
    throw new RangeError("Settlement ID is invalid.");
  }
  if (!Number.isSafeInteger(tokensGained) || tokensGained < 0) {
    throw new RangeError("Token reward must be a non-negative safe integer.");
  }
  if (
    !Number.isSafeInteger(expectedResetVersion) ||
    expectedResetVersion < 0
  ) {
    throw new RangeError("Reset version must be a non-negative safe integer.");
  }
  if (settlement.outcome === "victory") {
    if (
      !Number.isSafeInteger(settlement.stageIndex) ||
      settlement.stageIndex < 0
    ) {
      throw new RangeError("Stage index must be a non-negative safe integer.");
    }
    if (
      !Number.isSafeInteger(settlement.expGained) ||
      settlement.expGained < 0
    ) {
      throw new RangeError("Experience reward must be a non-negative safe integer.");
    }
    if (
      !Number.isSafeInteger(settlement.maxCombo) ||
      settlement.maxCombo < 0
    ) {
      throw new RangeError("Maximum combo must be a non-negative safe integer.");
    }
  }
  if (
    settlement.outcome === "defeat" &&
    settlement.stageIndex !== undefined &&
    (!Number.isSafeInteger(settlement.stageIndex) || settlement.stageIndex < 0)
  ) {
    throw new RangeError("Stage index must be a non-negative safe integer.");
  }
  const clearTokens =
    settlement.outcome === "victory" ? (settlement.clearTokens ?? 0) : 0;
  if (
    !Number.isSafeInteger(clearTokens) ||
    clearTokens < 0 ||
    clearTokens > tokensGained
  ) {
    throw new RangeError(
      "Clear reward must be a safe integer between 0 and the token reward.",
    );
  }
  const answerTokens = tokensGained - clearTokens;

  try {
    const docRef = doc(db, GAME_PROGRESS_PATH, uid);
    return await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(docRef);

      if (!snapshot.exists()) {
        throw new GameProgressResetConflictError();
      }

      const stored = snapshot.data();
      const latestProgress = settlementProgressFromData(stored);
      const receipts = parseAdventureSettlementReceipts(
        stored[ADVENTURE_SETTLEMENT_RECEIPTS_FIELD],
      );
      const existingReceipt = receipts.find(
        (receipt) => receipt.settlementId === settlement.settlementId,
      );
      if (existingReceipt) {
        if (
          existingReceipt.resetVersion !== latestProgress.resetVersion ||
          existingReceipt.resetVersion !== expectedResetVersion
        ) {
          throw new GameProgressResetConflictError();
        }
        return {
          tokenBalance: latestProgress.coins,
          progress: latestProgress,
          didLevelUp: existingReceipt.didLevelUp,
          isNewHighScore: existingReceipt.isNewHighScore,
          tokensAwarded: existingReceipt.tokensAwarded ?? tokensGained,
          isReplay: existingReceipt.isReplay ?? false,
        };
      }

      const resetVersion = parseStoredTokenBalance(stored.resetVersion);
      if (resetVersion !== expectedResetVersion) {
        throw new GameProgressResetConflictError();
      }

      const storedProgress = settlementProgressFromData(stored);
      // 重玩與否只看 transaction 讀到的存檔：兩個分頁同時破同一關，
      // 後寫入的那一筆在這裡就會被判成重玩，不會兩邊都拿首次通關的全額。
      const isReplay =
        settlement.stageIndex !== undefined &&
        isStageCompleted(
          settlement.stageIndex,
          storedProgress.currentStageIndex,
        );
      const tokensAwarded = adventureTokenReward({
        answerTokens,
        clearTokens,
        isReplay,
      });
      const currentBalance = storedProgress.coins;
      if (currentBalance > Number.MAX_SAFE_INTEGER - tokensAwarded) {
        throw new RangeError("Token balance exceeds the safe integer limit.");
      }
      const tokenBalance = currentBalance + tokensAwarded;
      const levelResult = calculateLevelUp(
        storedProgress.level,
        storedProgress.exp,
        settlement.outcome === "victory" ? settlement.expGained : 0,
      );
      const progress = {
        level: levelResult.newLevel,
        exp: levelResult.newExp,
        expToNextLevel: levelResult.expToNextLevel,
        currentStageIndex:
          settlement.outcome === "victory"
            ? Math.max(
                storedProgress.currentStageIndex,
                settlement.stageIndex + 1,
              )
            : storedProgress.currentStageIndex,
        totalQuizCompleted:
          storedProgress.totalQuizCompleted +
          (settlement.outcome === "victory" ? 1 : 0),
        highestCombo:
          settlement.outcome === "victory"
            ? Math.max(storedProgress.highestCombo, settlement.maxCombo)
            : storedProgress.highestCombo,
        totalBossDefeated:
          storedProgress.totalBossDefeated +
          (settlement.outcome === "victory" && settlement.bossDefeated ? 1 : 0),
        resetVersion,
        coins: tokenBalance,
      };
      const result = {
        tokenBalance,
        progress,
        didLevelUp:
          settlement.outcome === "victory" && levelResult.didLevelUp,
        isNewHighScore:
          settlement.outcome === "victory" &&
          settlement.maxCombo > storedProgress.highestCombo,
        tokensAwarded,
        isReplay,
      };

      transaction.update(docRef, {
        ...(settlement.outcome === "victory" ? progress : {}),
        ...legacySpiritFieldDeletes(),
        coins: tokenBalance,
        [ADVENTURE_SETTLEMENT_RECEIPTS_FIELD]: [
          ...receipts
            .filter((receipt) => receipt.resetVersion === resetVersion)
            .slice(-(MAX_ADVENTURE_SETTLEMENT_RECEIPTS - 1)),
          {
            settlementId: settlement.settlementId,
            resetVersion,
            didLevelUp: result.didLevelUp,
            isNewHighScore: result.isNewHighScore,
            tokensAwarded,
            isReplay,
          },
        ],
        updatedAt: serverTimestamp(),
      });
      return result;
    });
  } catch (error) {
    console.error("Error saving game progress with token reward:", error);
    throw error;
  }
}

export interface DailyTokenClaimResult {
  claimed: boolean;
  claimDate: string;
  tokenBalance: number;
  streakDays: number;
}

export interface DailyTokenBonusPreview {
  claimDate: string;
  bonus: DailyBonusResult;
}

function parseStoredTokenBalance(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function taipeiDateFromMillis(millis: number): string {
  const date = new Date(millis + TAIPEI_UTC_OFFSET_MS);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function readServerClaimState(uid: string) {
  const docRef = doc(db, GAME_PROGRESS_PATH, uid);
  // Resolve a serverTimestamp before reading. Unlike Date.now()/Timestamp.now(),
  // this value is assigned by Firestore and cannot be advanced by changing the
  // browser clock. A fixed app timezone also prevents timezone hopping.
  await updateDoc(docRef, { [DAILY_CLAIM_CLOCK_FIELD]: serverTimestamp() });
  const snapshot = await getDocFromServer(docRef);
  if (!snapshot.exists()) throw new Error("Player progress does not exist.");
  const millis = timestampMillis(snapshot.data()[DAILY_CLAIM_CLOCK_FIELD]);
  if (millis === null) throw new Error("Server claim time is unavailable.");
  return {
    claimDate: taipeiDateFromMillis(millis),
    data: snapshot.data(),
  };
}

export async function getDailyTokenBonusPreview(
  uid: string,
): Promise<DailyTokenBonusPreview> {
  const { claimDate, data } = await readServerClaimState(uid);
  return {
    claimDate,
    bonus: computeDailyBonus(
      typeof data.lastDailyClaimDate === "string"
        ? data.lastDailyClaimDate
        : "",
      claimDate,
      parseStoredTokenBalance(data.streakDays),
    ),
  };
}

/**
 * 每日獎勵的日期與金額都在服務內由 Firestore server time 推導。交易仍以
 * lastDailyClaimDate 做冪等檢查，所以多分頁同時領取只會有一筆成功。
 */
export async function claimDailyTokenBonus(
  uid: string,
): Promise<DailyTokenClaimResult> {
  const { claimDate } = await readServerClaimState(uid);

  const docRef = doc(db, GAME_PROGRESS_PATH, uid);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(docRef);
    if (!snapshot.exists()) {
      throw new Error("Player progress does not exist.");
    }

    const data = snapshot.data();
    const currentBalance = parseStoredTokenBalance(data.coins);
    if (data.lastDailyClaimDate === claimDate) {
      return {
        claimed: false,
        claimDate,
        tokenBalance: currentBalance,
        streakDays: parseStoredTokenBalance(data.streakDays),
      };
    }
    const bonus = computeDailyBonus(
      typeof data.lastDailyClaimDate === "string"
        ? data.lastDailyClaimDate
        : "",
      claimDate,
      parseStoredTokenBalance(data.streakDays),
    );
    const tokens = bonus.coins;
    if (currentBalance > Number.MAX_SAFE_INTEGER - tokens) {
      throw new RangeError("Token balance exceeds the safe integer limit.");
    }

    const tokenBalance = currentBalance + tokens;
    transaction.update(docRef, {
      coins: tokenBalance,
      ...legacySpiritFieldDeletes(),
      streakDays: bonus.streakDays,
      lastDailyClaimDate: claimDate,
      lastLoginDate: claimDate,
      updatedAt: serverTimestamp(),
    });
    return {
      claimed: true,
      claimDate,
      tokenBalance,
      streakDays: bonus.streakDays,
    };
  });
}

/**
 * 重設遊戲進度
 */
export async function resetGameProgress(uid: string): Promise<void> {
  try {
    const docRef = doc(db, GAME_PROGRESS_PATH, uid);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(docRef);
      const previousResetVersion = snapshot.exists()
        ? parseStoredTokenBalance(snapshot.data().resetVersion)
        : -1;
      if (previousResetVersion >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError("Reset version exceeds the safe integer limit.");
      }

      transaction.set(docRef, {
        ...DEFAULT_PLAYER_PROGRESS,
        resetVersion: previousResetVersion + 1,
        odl: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    console.error("Error resetting game progress:", error);
    throw error;
  }
}

/**
 * 計算獲得經驗後的等級變化
 */
export function calculateLevelUp(
  currentLevel: number,
  currentExp: number,
  expGained: number,
): {
  newLevel: number;
  newExp: number;
  expToNextLevel: number;
  didLevelUp: boolean;
} {
  const totalExp = currentExp + expGained;
  let level = currentLevel;
  let didLevelUp = false;

  // 檢查是否升級（最高等級由 LEVEL_EXP_TABLE 決定）
  while (level < LEVEL_EXP_TABLE.length && totalExp >= LEVEL_EXP_TABLE[level]) {
    level++;
    didLevelUp = true;
  }

  // 計算到下一級還需要多少經驗
  const expToNextLevel =
    level < LEVEL_EXP_TABLE.length ? LEVEL_EXP_TABLE[level] - totalExp : 0;

  return {
    newLevel: level,
    newExp: totalExp,
    expToNextLevel: Math.max(0, expToNextLevel),
    didLevelUp,
  };
}

/**
 * 獲取關卡資訊
 */
export function getStageById(stageId: string): Stage | undefined {
  return STAGES.find((s) => s.id === stageId);
}

/**
 * 獲取玩家可用的關卡
 */
export function getAvailableStages(
  playerLevel: number,
  currentStageIndex: number,
): Stage[] {
  return STAGES.filter((stage, index) => {
    // 必須達到關卡要求等級
    if (playerLevel < stage.requiredLevel) return false;
    // 必須按順序解鎖（只能玩已解鎖的關卡 + 下一關）
    if (index > currentStageIndex + 1) return false;
    return true;
  });
}

/**
 * 檢查關卡是否已完成
 */
export function isStageCompleted(
  stageIndex: number,
  currentStageIndex: number,
): boolean {
  return stageIndex < currentStageIndex;
}

/**
 * 檢查關卡是否可遊玩
 */
export function isStagePlayable(
  stageIndex: number,
  playerLevel: number,
  currentStageIndex: number,
): boolean {
  const stage = STAGES[stageIndex];
  if (!stage) return false;
  if (playerLevel < stage.requiredLevel) return false;
  if (stageIndex > currentStageIndex) return false;
  return true;
}

/**
 * 原子地加扭蛋代幣，不動其他欄位。
 *
 * 給單字大冒險以外的遊戲用（目前是甜心防衛隊的通關獎勵）。刻意不沿用
 * `saveProgressWithTokenReward`——那支綁著冒險進度的欄位與 resetVersion 驗證，
 * 對「只是想加錢」的呼叫端來說是不相干的耦合，而且會在文件不存在時直接丟錯。
 *
 * 用 transaction 從最新餘額加值，才不會蓋掉另一個分頁剛扣掉的抽卡費用。
 */
export async function awardGameCoins(
  uid: string,
  amount: number,
): Promise<number> {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError("Coin reward must be a non-negative safe integer.");
  }
  if (amount === 0) return fetchProgress(uid).then((p) => p?.coins ?? 0);

  // 沒玩過單字大冒險的人還沒有進度文件，先建一份再加值。
  await getOrCreateProgress(uid);

  return runTransaction(db, async (transaction) => {
    const award = await prepareCoinAward(transaction, uid);
    return award(amount);
  });
}

/**
 * 在呼叫端的 transaction 裡加扭蛋代幣（例如交單字練習功課時，和功課狀態一起寫入）。
 *
 * Firestore transaction 必須先讀後寫，所以這支先讀餘額、回傳一個之後才寫入的函式；
 * 請在任何寫入之前呼叫。進度文件必須已經存在（先呼叫 `getOrCreateProgress`）。
 */
export async function prepareCoinAward(
  transaction: Transaction,
  uid: string,
): Promise<(amount: number) => number> {
  const docRef = doc(db, GAME_PROGRESS_PATH, uid);
  const snapshot = await transaction.get(docRef);
  const current = snapshot.exists() ? parseStoredTokenBalance(snapshot.data().coins) : 0;

  return (amount: number) => {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError("Coin reward must be a non-negative safe integer.");
    }
    if (current > Number.MAX_SAFE_INTEGER - amount) {
      throw new RangeError("Token balance exceeds the safe integer limit.");
    }
    const balance = current + amount;
    transaction.update(docRef, { coins: balance, updatedAt: serverTimestamp() });
    return balance;
  };
}
