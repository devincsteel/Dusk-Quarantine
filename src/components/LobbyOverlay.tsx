import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Gamepad2,
  Keyboard,
  LogOut,
  Play,
  Plus,
  Radio,
  Trash2,
  Users,
} from 'lucide-react';
import { CHARACTERS, CHARACTER_MAP } from '../game/characters';
import { resolveWeaponElement } from '../game/elements';
import {
  CoopConnectionStatus,
  CoopRoomState,
  InputScheme,
  PersistentSave,
  SquadMemberConfig,
} from '../game/types';
import { useGamepadNav } from '../hooks/useGamepadNav';
import { ElementInline, ElementSymbol } from './ElementSymbol';

interface LobbyOverlayProps {
  save: PersistentSave;
  squad: SquadMemberConfig[];
  connectedGamepads: number;
  displayName: string;
  coopStatus: CoopConnectionStatus;
  coopRoom: CoopRoomState | null;
  coopLocalSlot: number;
  coopIsHost: boolean;
  coopError: string | null;
  coopNotice: string | null;
  onChangeDisplayName: (name: string) => void;
  onHostOnlineRoom: () => void;
  onJoinOnlineRoom: (code: string) => void;
  onLeaveOnlineRoom: () => void;
  onToggleSlotActive: (slotIndex: number) => void;
  onCycleInputScheme: (slotIndex: number) => void;
  onToggleAutoAim: (slotIndex: number) => void;
  onOpenArmoryForSlot: (slotIndex: number) => void;
  onStartRun: () => void;
}

const INPUT_LABELS: Record<InputScheme, string> = {
  p1_kb_mouse: 'KB/Mouse + Gamepad 1',
  p2_kb_arrows: 'Arrows + Auto/IJKL',
  gamepad_0: 'Gamepad 1',
  gamepad_1: 'Gamepad 2',
  gamepad_2: 'Gamepad 3',
  gamepad_3: 'Gamepad 4',
};

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  save,
  squad,
  connectedGamepads,
  displayName,
  coopStatus,
  coopRoom,
  coopLocalSlot,
  coopIsHost,
  coopError,
  coopNotice,
  onChangeDisplayName,
  onHostOnlineRoom,
  onJoinOnlineRoom,
  onLeaveOnlineRoom,
  onToggleSlotActive,
  onCycleInputScheme,
  onToggleAutoAim,
  onOpenArmoryForSlot,
  onStartRun,
}) => {
  const [showControlsGuide, setShowControlsGuide] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isOnline = Boolean(coopRoom);
  const activeCount = isOnline
    ? coopRoom!.members.length
    : squad.filter((s) => s.active).length;
  const unlockedCount = save.sandboxUnlockAll
    ? CHARACTERS.length
    : CHARACTERS.filter(
        (c) => c.unlockTier === 'Starter' || save.unlockedCharacterIds.includes(c.id)
      ).length;

  useGamepadNav({
    enabled: true,
    containerRef,
    onSecondaryAction: () => onOpenArmoryForSlot(isOnline ? coopLocalSlot : 0),
    onBack: () => {
      if (showControlsGuide) setShowControlsGuide(false);
    },
  });

  const handleCopyCode = () => {
    if (!coopRoom) return;
    navigator.clipboard?.writeText(coopRoom.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    onJoinOnlineRoom(joinCodeInput.trim());
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none"
    >
      {/* Slim 3-Zone Header */}
      <header className="w-full px-4 py-2 bg-[#0A080C]/84 backdrop-blur-sm border-b border-[#C4A880]/18 flex items-center justify-between gap-4 pointer-events-auto">
        <div className="font-display text-base font-bold tracking-wider text-[#F5EFE6] whitespace-nowrap shrink-0">
          Deadsector
        </div>

        <nav className="hidden md:flex items-center gap-4 text-xs font-medium text-[#C4B8A8]">
          <button
            data-gp-focus="true"
            onClick={() => onOpenArmoryForSlot(isOnline ? coopLocalSlot : 0)}
            className="hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Survivors ({unlockedCount}/{CHARACTERS.length})
          </button>
          <button
            data-gp-focus="true"
            onClick={() => setShowControlsGuide((v) => !v)}
            className="hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showControlsGuide ? 'Hide Controls' : 'Controls'}
          </button>
          <span className="text-[#A39788] font-mono-num whitespace-nowrap shrink-0">
            Pads:{' '}
            <strong className={connectedGamepads > 0 ? 'text-emerald-400' : 'text-[#EAE2D6]'}>
              {connectedGamepads}
            </strong>
          </span>
          <span className="text-[#A39788] font-mono-num whitespace-nowrap shrink-0">
            Best: <strong className="text-[#E4B866]">S{save.bestFloor}</strong>
          </span>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            data-gp-focus="true"
            onClick={onStartRun}
            disabled={isOnline && !coopIsHost}
            className={`px-3.5 py-1.5 font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isOnline && !coopIsHost
                ? 'bg-[#262028] text-[#8E8274] border border-[#C4A880]/15 cursor-not-allowed'
                : 'bg-[#9F1239] hover:bg-[#BE123C] text-[#F5EFE6] border border-rose-400/45'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isOnline
              ? coopIsHost
                ? `Launch Co-op (${activeCount}/4)`
                : 'Waiting for Host...'
              : activeCount === 1
                ? 'Play Solo'
                : `Deploy (${activeCount})`}
          </button>
        </div>
      </header>

      {/* Compact Top-Left Title — keeps center 3D character view completely open */}
      <div className="px-5 pt-2.5 max-w-md pointer-events-none">
        <div className="text-[11px] font-medium text-[#E4B866]">
          {isOnline
            ? `Online Co-op · Room ${coopRoom!.code}`
            : activeCount === 1
              ? 'Co-op Survival Shooter'
              : `${activeCount}-Player Local Co-op`}
        </div>
        <h1 className="font-display text-xl md:text-2xl font-bold text-[#F5EFE6] mt-0.5 leading-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
          Survive the Root Dark
        </h1>

        {showControlsGuide && (
          <div className="mt-2 p-3 gothic-plate pointer-events-auto grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
            <div>
              <div className="font-display font-bold text-[#E4B866] mb-1">Controller</div>
              <div className="text-[#C4B8A8] space-y-0.5">
                <div>R2 / RT: Shoot (Hip-Fire &amp; Aiming)</div>
                <div>L2 / LT: Aim &amp; Zoom · R-Stick: Look</div>
                <div>R1: Weapon Mod (100%) / Melee · D-Left: Melee</div>
                <div>L1 Tap: Blood Vial · L1 + R1: Archetype Skill</div>
                <div>Cross/A: Roll/Vault · Circle/B: Crouch/Slide</div>
                <div>Options / Menu (Start): Pause / Resume</div>
                <div>D-Pad/Stick: Navigate All Menus · △: Armory</div>
              </div>
            </div>
            <div>
              <div className="font-display font-bold text-[#EAE2D6] mb-1">Mouse &amp; Keyboard</div>
              <div className="text-[#C4B8A8] space-y-0.5">
                <div>L-Click: Shoot · R-Click: Zoom · F: Melee</div>
                <div>WASD: Move · Shift: Sprint · Space: Dodge</div>
                <div>Ctrl: Crouch/Slide · R: Reload · E: Interact</div>
                <div>Q: Special · G: Weapon Mod · C: Blood Vial</div>
                <div>T: Flashlight · Tab: Lock-On · Esc/P: Pause</div>
              </div>
            </div>
            <div>
              <div className="font-display font-bold text-rose-300 mb-1">
                5 Elements &amp; Co-op
              </div>
              <div className="text-[#C4B8A8] space-y-0.5">
                <div>Fire: Ignite Burn · Electric: Chain Overload</div>
                <div>Bleed: 5-Stack Hemorrhage Rupture</div>
                <div>Corrosive: +35% Armor Melt · Frost: Shatter</div>
                <div>Host / Join Code works in Lobby or Mid-Run!</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Compact Bottom Online Co-op + Squad Dock */}
      <div className="w-full px-4 pb-3 flex justify-center pointer-events-none">
        <div className="w-full max-w-[840px] gothic-plate p-2.5 pointer-events-auto space-y-2">
          {/* Online Co-op Room Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#C4A880]/15">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#F5EFE6]">
                <Radio className={`w-3.5 h-3.5 ${isOnline ? 'text-emerald-400' : 'text-[#E4B866]'}`} />
                <span>Co-op</span>
              </div>

              {!isOnline ? (
                <>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => onChangeDisplayName(e.target.value)}
                    maxLength={18}
                    placeholder="Callsign"
                    aria-label="Your Callsign"
                    className="w-24 px-2 py-1 gothic-plate-inset text-[11px] text-[#F5EFE6] placeholder:text-[#7D7164] focus:outline-none focus:border-[#D99B38]/70"
                  />
                  <button
                    data-gp-focus="true"
                    onClick={onHostOnlineRoom}
                    disabled={coopStatus === 'connecting'}
                    className="px-2.5 py-1 bg-emerald-800 hover:bg-emerald-700 border border-emerald-500/40 text-[#F5EFE6] text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {coopStatus === 'connecting' ? 'Connecting...' : 'Host'}
                  </button>
                  <form onSubmit={handleJoinSubmit} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) =>
                        setJoinCodeInput(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
                        )
                      }
                      placeholder="6-CHAR CODE"
                      aria-label="Friend Room Code"
                      className="w-28 px-2.5 py-1.5 gothic-plate-inset text-xs font-mono-num tracking-widest uppercase text-[#F5EFE6] placeholder:text-[#7D7164] focus:outline-none focus:border-[#D99B38]/70"
                    />
                    <button
                      data-gp-focus="true"
                      type="submit"
                      disabled={joinCodeInput.trim().length < 4 || coopStatus === 'connecting'}
                      className="px-3 py-1.5 gothic-plate-soft hover:border-[#D99B38]/60 disabled:opacity-45 text-[#EAE2D6] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Join by Code
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="px-3 py-1 gothic-plate-inset border-emerald-600/45 text-xs font-mono-num text-emerald-300 flex items-center gap-2">
                    <span className="text-[#8E8274]">ROOM</span>
                    <strong className="tracking-widest text-sm text-[#F5EFE6]">
                      {coopRoom!.code}
                    </strong>
                  </div>
                  <button
                    data-gp-focus="true"
                    onClick={handleCopyCode}
                    className="px-2.5 py-1.5 gothic-plate-soft hover:border-[#D99B38]/60 text-xs font-medium text-[#EAE2D6] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Code
                      </>
                    )}
                  </button>
                  <span className="text-xs text-[#C4B8A8]">
                    {coopIsHost
                      ? 'You are Host · Friends can join now or mid-run'
                      : 'Connected to Host Squad'}
                  </span>
                  <button
                    data-gp-focus="true"
                    onClick={onLeaveOnlineRoom}
                    className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-xs font-medium text-rose-200 flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave Room
                  </button>
                </div>
              )}
            </div>

            <div className="text-xs">
              {coopError ? (
                <span className="text-rose-400 font-medium">{coopError}</span>
              ) : coopNotice ? (
                <span className="text-emerald-300 font-medium">{coopNotice}</span>
              ) : (
                <span className="text-[#8E8274] font-mono-num text-[11px]">
                  D-Pad / Stick: Navigate · ✕ Select · △ Armory
                </span>
              )}
            </div>
          </div>

          {/* Compact Squad Grid */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5EFE6]">
              <Users className="w-3.5 h-3.5 text-[#E4B866]" />
              <span className="font-display">
                {isOnline ? `Squad (${activeCount}/4)` : 'Squad'}
              </span>
              <span className="text-[11px] font-normal text-[#8E8274]">
                · Click card to swap character
              </span>
            </div>
            <div className="text-[11px] text-[#8E8274] font-mono-num">
              {connectedGamepads > 0
                ? `${connectedGamepads} Pad${connectedGamepads > 1 ? 's' : ''}`
                : 'KB + Pad Ready'}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {squad.map((slot) => {
              const onlineMember = coopRoom?.members.find((m) => m.slotIndex === slot.slotIndex);
              const isActive = isOnline ? Boolean(onlineMember) : slot.active;
              const charId = isOnline && onlineMember ? onlineMember.characterId : slot.characterId;
              const char = CHARACTER_MAP.get(charId);
              const isOwnSlot = !isOnline || slot.slotIndex === coopLocalSlot;
              const charElem = char ? resolveWeaponElement(char.weapon, char.id) : 'physical';

              if (!isActive) {
                if (isOnline) {
                  return (
                    <div
                      key={slot.slotIndex}
                      className="h-[76px] gothic-plate-inset border-dashed flex flex-col items-center justify-center gap-0.5 text-[#7D7164]"
                    >
                      <span className="text-[11px] font-semibold">
                        Open Slot (P{slot.slotIndex + 1})
                      </span>
                      <span className="text-[10px] font-mono-num">{coopRoom!.code}</span>
                    </div>
                  );
                }
                return (
                  <button
                    key={slot.slotIndex}
                    data-gp-focus="true"
                    onClick={() => onToggleSlotActive(slot.slotIndex)}
                    className="h-[76px] gothic-plate-inset border-dashed hover:border-[#D99B38]/60 transition-colors flex flex-col items-center justify-center gap-1 text-[#9A8E7F] hover:text-[#EAE2D6] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="text-[11px] font-semibold">
                      Add P{slot.slotIndex + 1}
                    </span>
                  </button>
                );
              }

              return (
                <div
                  key={slot.slotIndex}
                  className={`p-2 flex flex-col justify-between gap-1.5 ${
                    isOnline && isOwnSlot
                      ? 'gothic-plate-soft border-[#D99B38]/60'
                      : 'gothic-plate-inset'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      data-gp-focus={isOwnSlot ? 'true' : undefined}
                      onClick={() => isOwnSlot && onOpenArmoryForSlot(slot.slotIndex)}
                      disabled={!isOwnSlot}
                      className={`text-left group min-w-0 flex-1 ${
                        !isOwnSlot ? 'cursor-default' : 'cursor-pointer'
                      }`}
                    >
                      <div className="text-[11px] text-[#A39788] flex items-center justify-between gap-1.5">
                        <span className="truncate">
                          {isOnline && onlineMember
                            ? `${onlineMember.displayName}${onlineMember.isHost ? ' (Host)' : ''}`
                            : `Player ${slot.slotIndex + 1}`}{' '}
                          · {char?.archetype}
                        </span>
                        <ElementInline element={charElem} size={11} showLabel={false} />
                      </div>
                      <div className="font-display font-bold text-sm text-[#F5EFE6] group-hover:text-[#E4B866] transition-colors truncate mt-0.5 flex items-center gap-1.5">
                        <ElementSymbol element={charElem} size={13} />
                        <span className="truncate">{char?.name}</span>
                      </div>
                      <div className="text-[11px] text-[#9A8E7F] truncate">{char?.weapon.name}</div>
                    </button>
                    {!isOnline && slot.slotIndex > 0 && (
                      <button
                        data-gp-focus="true"
                        onClick={() => onToggleSlotActive(slot.slotIndex)}
                        aria-label={`Remove Player ${slot.slotIndex + 1}`}
                        className="p-1 text-[#7D7164] hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#C4A880]/12">
                    {isOnline ? (
                      <div className="text-[11px] text-[#C4B8A8] flex items-center justify-between w-full">
                        <span
                          className={
                            isOwnSlot ? 'text-[#E4B866] font-semibold' : 'text-emerald-300'
                          }
                        >
                          {isOwnSlot ? 'You (Select to Swap)' : 'Online Ally'}
                        </span>
                        <span className="text-[#8E8274]">P{slot.slotIndex + 1}</span>
                      </div>
                    ) : (
                      <>
                        <button
                          data-gp-focus="true"
                          onClick={() => onCycleInputScheme(slot.slotIndex)}
                          className="text-[11px] text-[#C4B8A8] hover:text-[#F5EFE6] flex items-center gap-1 truncate cursor-pointer"
                        >
                          {slot.inputScheme.startsWith('gamepad') ||
                          (slot.slotIndex === 0 && connectedGamepads > 0) ? (
                            <Gamepad2 className="w-3 h-3 text-emerald-400 shrink-0" />
                          ) : (
                            <Keyboard className="w-3 h-3 text-[#E4B866] shrink-0" />
                          )}
                          <span className="truncate">{INPUT_LABELS[slot.inputScheme]}</span>
                        </button>

                        <button
                          data-gp-focus="true"
                          onClick={() => onToggleAutoAim(slot.slotIndex)}
                          className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                            slot.autoAim
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-600/40'
                              : 'bg-[#171219] text-[#A39788] hover:text-[#EAE2D6] border border-[#C4A880]/15'
                          }`}
                        >
                          {slot.autoAim ? 'Auto-Aim' : 'Manual'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
