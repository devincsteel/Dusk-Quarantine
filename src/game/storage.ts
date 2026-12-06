import { CHARACTERS } from './characters';
import { PersistentSave } from './types';

const STORAGE_KEY = 'deadsector_save_v2';

const DEFAULT_UNLOCKED = CHARACTERS.filter((c) => c.unlockTier === 'Starter').map(
  (c) => c.id
);

export function loadSave(): PersistentSave {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        bioCores: 0,
        unlockedCharacterIds: [...DEFAULT_UNLOCKED],
        sandboxUnlockAll: false,
        bestFloor: 0,
        totalRuns: 0,
        totalKills: 0,
        totalCratesSmashed: 0,
        totalBarrelsDetonated: 0,
        totalBossesSlain: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistentSave>;
    const mergedUnlocked = Array.from(
      new Set([...DEFAULT_UNLOCKED, ...(parsed.unlockedCharacterIds ?? [])])
    );
    return {
      bioCores: typeof parsed.bioCores === 'number' ? parsed.bioCores : 0,
      unlockedCharacterIds: mergedUnlocked,
      sandboxUnlockAll: Boolean(parsed.sandboxUnlockAll),
      bestFloor: typeof parsed.bestFloor === 'number' ? parsed.bestFloor : 0,
      totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
      totalKills: typeof parsed.totalKills === 'number' ? parsed.totalKills : 0,
      totalCratesSmashed:
        typeof parsed.totalCratesSmashed === 'number' ? parsed.totalCratesSmashed : 0,
      totalBarrelsDetonated:
        typeof parsed.totalBarrelsDetonated === 'number'
          ? parsed.totalBarrelsDetonated
          : 0,
      totalBossesSlain:
        typeof parsed.totalBossesSlain === 'number' ? parsed.totalBossesSlain : 0,
    };
  } catch {
    return {
      bioCores: 0,
      unlockedCharacterIds: [...DEFAULT_UNLOCKED],
      sandboxUnlockAll: false,
      bestFloor: 0,
      totalRuns: 0,
      totalKills: 0,
      totalCratesSmashed: 0,
      totalBarrelsDetonated: 0,
      totalBossesSlain: 0,
    };
  }
}

export function writeSave(save: PersistentSave): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // ignore storage quota errors
  }
}
