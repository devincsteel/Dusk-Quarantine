import React, { useMemo, useRef, useState } from 'react';
import { Compass, Lock, Shield, Sparkles, Unlock, X } from 'lucide-react';
import { CHARACTERS, getCharacterWeightSpec, getRemnantLoadout } from '../game/characters';
import {
  resolvePowerElement,
  resolveSidearmElement,
  resolveWeaponElement,
} from '../game/elements';
import { CharacterClass, CharacterDef, PersistentSave, UnlockTier } from '../game/types';
import { useGamepadNav } from '../hooks/useGamepadNav';
import { ElementInline, ElementSymbol } from './ElementSymbol';

interface ArmoryModalProps {
  save: PersistentSave;
  targetSlotIndex: number;
  assignedCharacterId: string;
  onAssignCharacter: (slotIndex: number, characterId: string) => void;
  onToggleSandbox: () => void;
  onPreviewCharacter: (characterId: string | null) => void;
  onClose: () => void;
}

const ARCHETYPE_FILTERS: ('All' | CharacterClass)[] = [
  'All',
  'Vanguard',
  'Marksman',
  'Technomancer',
  'Bio-Alchemist',
];

const TIER_COLORS: Record<UnlockTier, string> = {
  Starter: 'text-[#C4B8A8]',
  Secret: 'text-sky-300',
  'Hard Secret': 'text-[#E4B866]',
  'Apex Secret': 'text-rose-400',
};

export const ArmoryModal: React.FC<ArmoryModalProps> = ({
  save,
  targetSlotIndex,
  assignedCharacterId,
  onAssignCharacter,
  onToggleSandbox,
  onPreviewCharacter,
  onClose,
}) => {
  const [filter, setFilter] = useState<'All' | CharacterClass>('All');
  const [selectedId, setSelectedId] = useState<string>(assignedCharacterId);
  const containerRef = useRef<HTMLDivElement>(null);

  const cycleFilter = (delta: number) => {
    setFilter((cur) => {
      const idx = ARCHETYPE_FILTERS.indexOf(cur);
      return ARCHETYPE_FILTERS[(idx + delta + ARCHETYPE_FILTERS.length) % ARCHETYPE_FILTERS.length];
    });
  };

  useGamepadNav({
    enabled: true,
    containerRef,
    onBack: onClose,
    onPrevTab: () => cycleFilter(-1),
    onNextTab: () => cycleFilter(1),
  });

  const filtered = useMemo(() => {
    if (filter === 'All') return CHARACTERS;
    return CHARACTERS.filter((c) => c.archetype === filter);
  }, [filter]);

  const selectedChar = useMemo(
    () => CHARACTERS.find((c) => c.id === selectedId) ?? CHARACTERS[0],
    [selectedId]
  );

  const isUnlocked = (char: CharacterDef) =>
    save.sandboxUnlockAll ||
    char.unlockTier === 'Starter' ||
    save.unlockedCharacterIds.includes(char.id);

  const selectedUnlocked = isUnlocked(selectedChar);
  const unlockedCount = CHARACTERS.filter((c) => isUnlocked(c)).length;

  const handleSelectCard = (char: CharacterDef) => {
    setSelectedId(char.id);
    onPreviewCharacter(char.id);
  };

  const getProgressLine = (charId: string): string | null => {
    if (charId === 'vesper_toxin') {
      return `Crates Smashed: ${Math.min(6, save.totalCratesSmashed)} / 6`;
    }
    if (charId === 'sylvie_hunter') {
      return `Total Kills: ${Math.min(120, save.totalKills)} / 120`;
    }
    if (charId === 'cole_gunslinger') {
      return `Bosses Slain: ${Math.min(1, save.totalBossesSlain)} / 1`;
    }
    return null;
  };

  const progressLine = getProgressLine(selectedChar.id);
  const loadout = getRemnantLoadout(selectedChar);
  const weightSpec = getCharacterWeightSpec(selectedChar);
  const primaryElem = resolveWeaponElement(selectedChar.weapon, selectedChar.id);
  const sidearmElem = resolveSidearmElement(selectedChar);
  const powerElem = resolvePowerElement(selectedChar.power.id);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-30 flex items-stretch justify-between pointer-events-none p-3 gap-4"
    >
      {/* Compact Left Roster Plate */}
      <div className="w-full max-w-[430px] gothic-plate flex flex-col overflow-hidden pointer-events-auto">
        <div className="px-3.5 py-2.5 border-b border-[#C4A880]/18 flex items-center justify-between gap-3 bg-[#0D0A0E]/88">
          <div>
            <h2 className="font-display text-base font-bold text-[#F5EFE6]">Survivor Armory</h2>
            <p className="text-[11px] text-[#A39788] font-mono-num">
              {unlockedCount}/{CHARACTERS.length} · Player {targetSlotIndex + 1}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              data-gp-focus="true"
              onClick={onClose}
              aria-label="Close Armory"
              className="p-1.5 gothic-plate-soft text-[#C4B8A8] hover:text-[#F5EFE6] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Compact Archetype Filter Bar + Sandbox Toggle */}
        <div className="px-3 py-2 border-b border-[#C4A880]/15 flex items-center justify-between gap-2 flex-wrap bg-[#110D12]/88">
          <div className="flex items-center gap-0.5 gothic-plate-inset p-0.5">
            {ARCHETYPE_FILTERS.map((f) => (
              <button
                key={f}
                data-gp-focus="true"
                onClick={() => setFilter(f)}
                className={`px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === f
                    ? 'bg-[#D99B38] text-[#120D0A] font-semibold'
                    : 'text-[#A39788] hover:text-[#EAE2D6]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <button
            data-gp-focus="true"
            onClick={onToggleSandbox}
            className={`px-2 py-0.5 text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              save.sandboxUnlockAll
                ? 'border-emerald-600/60 bg-emerald-950/50 text-emerald-300'
                : 'border-[#C4A880]/20 bg-[#171219] text-[#A39788] hover:text-[#EAE2D6]'
            }`}
          >
            {save.sandboxUnlockAll ? 'All Open' : 'Unlock All'}
          </button>
        </div>

        {/* 20 Survivors Compact Grid */}
        <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-2 gap-1.5">
          {filtered.map((char) => {
            const unlocked = isUnlocked(char);
            const active = char.id === selectedChar.id;
            const equipped = char.id === assignedCharacterId;
            const charElem = resolveWeaponElement(char.weapon, char.id);
            return (
              <button
                key={char.id}
                data-gp-focus="true"
                onClick={() => handleSelectCard(char)}
                className={`text-left p-3 transition-all flex flex-col gap-1.5 cursor-pointer ${
                  active
                    ? 'gothic-plate-soft border-[#D99B38]/75 bg-[#231B1F]'
                    : 'gothic-plate-inset hover:border-[#C4A880]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ElementSymbol element={charElem} size={13} />
                    <span className="font-display font-bold text-sm text-[#F5EFE6] truncate">
                      {String(char.index).padStart(2, '0')}. {char.name}
                    </span>
                  </div>
                  {unlocked ? (
                    equipped ? (
                      <span className="text-[11px] font-medium text-[#E4B866] shrink-0">
                        Equipped
                      </span>
                    ) : (
                      <Unlock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[#7D7164] shrink-0" />
                  )}
                </div>
                <div className="text-xs text-[#A39788] truncate">
                  {char.title} ·{' '}
                  <span className={TIER_COLORS[char.unlockTier]}>{char.unlockTier}</span>
                </div>
                <div className="text-[11px] text-[#8E8274] truncate">
                  {unlocked ? char.weapon.name : 'Locked — Discover in-game secret'}
                </div>
              </button>
            );
          })}
        </div>

        <div className="px-5 py-2.5 border-t border-[#C4A880]/15 bg-[#0D0A0E]/90 text-[11px] font-mono-num text-[#8E8274] flex items-center justify-between">
          <span>D-Pad / Stick: Browse</span>
          <span>L1 / R1: Filter · ✕ Select · ○ Back</span>
        </div>
      </div>

      {/* Compact Right Selected Character Inspector */}
      <div className="w-full max-w-[330px] max-h-[calc(100vh-1.5rem)] overflow-y-auto self-end gothic-plate p-3.5 pointer-events-auto flex flex-col gap-2.5">
        <div>
          <div className="text-[11px] text-[#A39788]">
            {selectedChar.archetype} ·{' '}
            <span className={TIER_COLORS[selectedChar.unlockTier]}>
              {selectedChar.unlockTier}
            </span>
          </div>
          <h3 className="font-display text-lg font-bold text-[#F5EFE6] mt-0.5 leading-tight">
            {selectedChar.name} — {selectedChar.title}
          </h3>
          <p className="text-[11px] text-[#E4B866]/90 leading-snug mt-1">{selectedChar.bio}</p>
        </div>

        {/* Base Stats & Dodge Weight Tier */}
        <div className="grid grid-cols-4 gap-2 py-2.5 border-y border-[#C4A880]/20 text-xs">
          <div>
            <div className="text-[#8E8274]">Health</div>
            <div className="font-mono-num font-bold text-[#F5EFE6] text-sm">
              {selectedChar.maxHp}
            </div>
          </div>
          <div>
            <div className="text-[#8E8274]">Speed</div>
            <div className="font-mono-num font-bold text-[#F5EFE6] text-sm">
              {selectedChar.moveSpeed.toFixed(1)} m/s
            </div>
          </div>
          <div>
            <div className="text-[#8E8274]">Crit</div>
            <div className="font-mono-num font-bold text-[#E4B866] text-sm">
              {Math.round(selectedChar.critChance * 100)}%
            </div>
          </div>
          <div>
            <div className="text-[#8E8274]">Weight</div>
            <div
              className="font-mono-num font-bold text-sm truncate"
              style={{ color: weightSpec.color }}
            >
              {weightSpec.tier === 'Ultra-Heavy' ? 'Ultra' : weightSpec.tier}
            </div>
          </div>
        </div>

        {/* Unique Elemental Weapon Loadout */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#EAE2D6]">
            <span className="flex items-center gap-1.5 truncate">
              <ElementSymbol element={primaryElem} size={14} />
              <span className="truncate">Primary: {selectedChar.weapon.name}</span>
            </span>
            <ElementInline element={primaryElem} size={12} />
          </div>
          <div className="text-xs text-[#A39788] font-mono-num">
            {selectedChar.weapon.damage} dmg × {selectedChar.weapon.projectilesPerShot} ·{' '}
            {selectedChar.weapon.fireRate.toFixed(1)}/s · {selectedChar.weapon.caliber}
          </div>
          <div className="text-xs text-[#C4B8A8] pt-0.5 flex items-center justify-between gap-2">
            <span>
              Sidearm: <strong className="text-[#F5EFE6]">{loadout.sidearm.name}</strong>
            </span>
            <ElementInline element={sidearmElem} size={12} />
          </div>
        </div>

        {/* Unique Signature Power */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-300">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Skill: {selectedChar.power.name}
            </span>
            <div className="flex items-center gap-2">
              <ElementInline element={powerElem} size={12} />
              <span className="font-mono-num text-[#8E8274]">{selectedChar.power.cooldown}s</span>
            </div>
          </div>
          <p className="text-xs text-[#C4B8A8] leading-relaxed">{selectedChar.power.description}</p>
        </div>

        {/* Passive Trait */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Shield className="w-3.5 h-3.5" />
            <span>Passive: {selectedChar.passiveName}</span>
          </div>
          <p className="text-xs text-[#C4B8A8]">{selectedChar.passiveDesc}</p>
        </div>

        {/* Unlock Clue Box */}
        <div className="p-3 gothic-plate-inset space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E4B866]">
            <Compass className="w-3.5 h-3.5" />
            <span>
              {selectedUnlocked ? 'Unlock Requirement Completed' : 'Easter Egg / Secret Clue'}
            </span>
          </div>
          <p className="text-xs text-[#C4B8A8] leading-relaxed">{selectedChar.unlockHint}</p>
          {progressLine && !selectedUnlocked && (
            <div className="text-[11px] font-mono-num text-emerald-300 pt-1">{progressLine}</div>
          )}
        </div>

        {/* Action Button */}
        <div className="pt-1 flex items-center gap-2">
          {selectedUnlocked ? (
            <button
              data-gp-focus="true"
              onClick={() => {
                onAssignCharacter(targetSlotIndex, selectedChar.id);
                onClose();
              }}
              className="flex-1 py-2.5 px-4 bg-[#9F1239] hover:bg-[#BE123C] border border-rose-400/40 text-[#F5EFE6] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              Equip for Player {targetSlotIndex + 1}
            </button>
          ) : (
            <div className="flex-1 py-2.5 px-4 gothic-plate-inset text-center text-xs font-medium text-[#8E8274]">
              Complete the secret in-game to unlock
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
