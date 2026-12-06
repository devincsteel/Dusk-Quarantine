import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Gamepad2,
  Keyboard,
  LogOut,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ELEMENT_META } from '../game/elements';
import { RELICS } from '../game/relics';
import { ElementType, GameHudState, WeaponDossierSnapshot } from '../game/types';
import { useGamepadNav } from '../hooks/useGamepadNav';
import { ElementInline, ElementSymbol } from './ElementSymbol';

interface PauseModalProps {
  hud: GameHudState;
  muted: boolean;
  onResume: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onExitToMenu: () => void;
  onSwapWeapon: (slotIndex: number) => void;
}

type PauseTab = 'loadout' | 'skills' | 'relics' | 'controls';

const TABS: { id: PauseTab; label: string }[] = [
  { id: 'loadout', label: 'Loadout & Elements' },
  { id: 'skills', label: 'Skills & Passives' },
  { id: 'relics', label: 'Relics & Run' },
  { id: 'controls', label: 'Controls & Pad' },
];

const ALL_ELEMENTS: Exclude<ElementType, 'physical'>[] = [
  'fire',
  'electric',
  'bleed',
  'corrosive',
  'frost',
];

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const CornerRivets: React.FC = () => (
  <>
    <span className="pointer-events-none absolute top-2 left-2 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute top-2 right-2 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute bottom-2 left-2 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute bottom-2 right-2 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
  </>
);

function WeaponPlate({
  label,
  spec,
  isActive,
}: {
  label: string;
  spec: WeaponDossierSnapshot;
  isActive: boolean;
}) {
  const meta = ELEMENT_META[spec.element] ?? ELEMENT_META.physical;
  return (
    <div
      className={`p-4 transition-colors ${
        isActive
          ? 'gothic-plate-soft border-[#D99B38]/55 bg-[#211A1E]/95'
          : 'gothic-plate-inset opacity-90'
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="text-[11px] text-[#A39788] flex items-center gap-2 flex-wrap">
            <span>
              {label} · {spec.firingMode}
            </span>
            <span aria-hidden="true">·</span>
            <ElementInline element={spec.element} size={13} />
          </div>
          <div className="font-display text-base font-bold text-[#EAE2D6] leading-tight mt-1">
            {spec.name}
          </div>
          <div className="text-xs text-[#9A8E7F] mt-0.5">{spec.caliber}</div>
        </div>
        <div className="text-right shrink-0">
          <div
            className="text-[11px] font-semibold"
            style={{ color: isActive ? '#E4B866' : '#7D7164' }}
          >
            {isActive ? 'Equipped' : 'Holstered'}
          </div>
          <div className="text-sm font-bold text-[#EAE2D6] font-mono-num mt-0.5">
            {spec.magSize > 0 ? `${spec.ammo} / ${spec.magSize}` : 'Blade'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5 pt-2.5 border-t border-[#C4A880]/15 text-xs">
        <div>
          <div className="text-[10px] text-[#8E8274]">Damage</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">{spec.damage}</div>
        </div>
        <div>
          <div className="text-[10px] text-[#8E8274]">Fire Rate</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">{spec.fireRate}/s</div>
        </div>
        <div>
          <div className="text-[10px] text-[#8E8274]">Reload</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">
            {spec.magSize > 0 ? `${spec.reloadTime}s` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#8E8274]">Pierce</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">{spec.pierce}</div>
        </div>
        <div>
          <div className="text-[10px] text-[#8E8274]">Stagger</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">{spec.knockback}</div>
        </div>
        <div>
          <div className="text-[10px] text-[#8E8274]">Range</div>
          <div className="font-semibold text-[#EAE2D6] font-mono-num">{spec.range}m</div>
        </div>
      </div>

      <div className="mt-3 pt-2 border-t border-[#C4A880]/12 text-[11px] text-[#C4B8A8] flex items-center gap-2">
        <ElementSymbol element={spec.element} size={13} />
        <span>
          <strong style={{ color: meta.color }}>{meta.effectTitle}:</strong> {meta.effectSummary}
        </span>
      </div>
    </div>
  );
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  muted,
  onResume,
  onToggleMute,
  onRestart,
  onExitToMenu,
  onSwapWeapon,
}) => {
  const [activeTab, setActiveTab] = useState<PauseTab>('loadout');
  const [selectedSlot, setSelectedSlot] = useState<number>(
    hud.players.find((p) => p.isLocalControlled)?.slotIndex ?? hud.players[0]?.slotIndex ?? 0
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  const player = hud.players.find((p) => p.slotIndex === selectedSlot) ?? hud.players[0];

  const cycleTab = (delta: number) => {
    setActiveTab((cur) => {
      const idx = TABS.findIndex((t) => t.id === cur);
      return TABS[(idx + delta + TABS.length) % TABS.length].id;
    });
  };

  useGamepadNav({
    enabled: true,
    containerRef: modalRef,
    onBack: onResume,
    onPrevTab: () => cycleTab(-1),
    onNextTab: () => cycleTab(1),
    onSecondaryAction: () => {
      if (player) onSwapWeapon(player.slotIndex);
    },
  });

  const handleCopyCode = () => {
    if (!hud.coopCode) return;
    navigator.clipboard?.writeText(hud.coopCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  if (!player) return null;

  const hpPct = Math.max(0, Math.min(100, (player.hp / Math.max(1, player.maxHp)) * 100));
  const stamPct = Math.max(
    0,
    Math.min(100, (player.stamina / Math.max(1, player.maxStamina)) * 100)
  );
  const trig = hud.triggerTelemetry;

  return (
    <div
      ref={modalRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060508]/82 p-3 sm:p-4 pointer-events-auto"
    >
      <div className="w-full max-w-[800px] max-h-[86vh] flex flex-col gothic-plate overflow-hidden text-[#EAE2D6]">
        <CornerRivets />

        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#C4A880]/18 bg-[#0D0A0E]/88">
          <div>
            <div className="text-[11px] text-rose-400 font-medium">
              Paused · Sector {String(hud.floor).padStart(2, '0')} · Wave {hud.wave}/
              {hud.totalWavesInFloor}
            </div>
            <h2 className="font-display text-lg font-bold text-[#F5EFE6]">
              {hud.biome.name}
            </h2>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {hud.coopCode && (
              <button
                data-gp-focus="true"
                onClick={handleCopyCode}
                className="flex items-center gap-1 px-2.5 py-1 gothic-plate-soft border-emerald-700/50 text-emerald-300 hover:text-[#EAE2D6] font-mono-num text-[11px] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{hud.coopCode}</span>
              </button>
            )}
            <div className="hidden sm:flex items-center gap-2.5 font-mono-num text-[11px] text-[#C4B8A8]">
              <span>{formatTime(hud.elapsedSeconds)}</span>
              <span aria-hidden="true">·</span>
              <span>
                Slain <strong className="text-[#EAE2D6]">{hud.totalKills}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Cores <strong className="text-[#E4B866]">{hud.runBioCores}</strong>
              </span>
            </div>
            <button
              data-gp-focus="true"
              onClick={onResume}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#9F1239] hover:bg-[#BE123C] border border-rose-400/40 text-[#F5EFE6] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3 h-3 fill-current" />
              Resume
            </button>
          </div>
        </div>

        {/* Compact Tab Strip */}
        <div className="flex items-center justify-between px-4 border-b border-[#C4A880]/18 bg-[#110D12]/90">
          <div className="flex items-center gap-1 overflow-x-auto">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  data-gp-focus="true"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 text-[11px] font-display font-bold tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#D99B38] text-[#F5EFE6]'
                      : 'border-transparent text-[#8E8274] hover:text-[#EAE2D6]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="hidden md:block text-[10px] font-mono-num text-[#8E8274] whitespace-nowrap">
            L1/R1 Tabs · Options / ○ Resume
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {hud.players.length > 1 && (activeTab === 'loadout' || activeTab === 'skills') && (
            <div className="flex items-center gap-2 flex-wrap">
              {hud.players.map((p) => (
                <button
                  key={p.slotIndex}
                  data-gp-focus="true"
                  onClick={() => setSelectedSlot(p.slotIndex)}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    p.slotIndex === player.slotIndex
                      ? 'gothic-plate-soft border-[#D99B38]/65 text-[#E4B866]'
                      : 'gothic-plate-inset text-[#A39788] hover:text-[#EAE2D6]'
                  }`}
                >
                  P{p.slotIndex + 1} · {p.remoteDisplayName ? `${p.remoteDisplayName} (${p.name})` : p.name}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'loadout' && (
            <>
              {/* Survivor Vitality & Blood Vials Plate */}
              <div className="gothic-plate-inset p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-5">
                  <div className="text-xs text-[#A39788]">
                    {player.archetype} · {player.weightSummary.label}
                  </div>
                  <div className="font-display text-xl font-bold text-[#F5EFE6] mt-0.5">
                    {player.name} — {player.title}
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-xs font-mono-num text-[#C4B8A8]">
                    <span>
                      Vials:{' '}
                      <strong className="text-rose-400">
                        {player.flasks}/{player.maxFlasks}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Slain: <strong className="text-[#EAE2D6]">{player.kills}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Damage:{' '}
                      <strong className="text-[#E4B866]">
                        {player.damageDealt.toLocaleString()}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="md:col-span-7 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#C4B8A8]">Vitality</span>
                      <span className="font-mono-num font-bold text-[#F5EFE6]">
                        {player.hp} / {player.maxHp}
                      </span>
                    </div>
                    <div className="relative h-3.5 bg-[#08060B] comic-bar-frame overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${hpPct}%`,
                          background: 'linear-gradient(90deg, #5c0f1d 0%, #e11d48 100%)',
                          boxShadow: 'inset 0 2px 0 rgba(255,220,220,0.3)',
                        }}
                      />
                      <span className="pointer-events-none absolute inset-y-0 left-1/4 w-[2px] bg-[#040307]/85" />
                      <span className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] bg-[#040307]/90" />
                      <span className="pointer-events-none absolute inset-y-0 left-3/4 w-[2px] bg-[#040307]/85" />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#C4B8A8]">Stamina</span>
                      <span className="font-mono-num font-bold text-[#E4B866]">
                        {player.stamina} / {player.maxStamina}
                      </span>
                    </div>
                    <div className="h-2 gothic-plate-inset overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${stamPct}%`,
                          background: 'linear-gradient(90deg, #785525 0%, #d9a046 100%)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Equipped Firearms & Elemental Affinities */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-sm font-bold tracking-wider text-[#E4B866]">
                    Equipped Armaments &amp; Elemental Infusions
                  </h3>
                  <button
                    data-gp-focus="true"
                    onClick={() => onSwapWeapon(player.slotIndex)}
                    className="flex items-center gap-1.5 px-3 py-1.5 gothic-plate-soft hover:border-[#D99B38]/65 text-xs font-semibold text-[#EAE2D6] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#E4B866]" />
                    Swap Active Weapon (△ / Y)
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <WeaponPlate
                    label="Primary"
                    spec={player.primarySpec}
                    isActive={player.activeSlot === 'primary'}
                  />
                  <WeaponPlate
                    label="Sidearm"
                    spec={player.sidearmSpec}
                    isActive={player.activeSlot === 'sidearm'}
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'skills' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="gothic-plate-inset p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-[#E4B866]">
                      <Shield className="w-3.5 h-3.5" /> Unique Passive
                    </span>
                    {player.passiveActiveLabel && (
                      <span className="text-[11px] font-mono-num text-emerald-300">
                        {player.passiveActiveLabel}
                      </span>
                    )}
                  </div>
                  <div className="font-display text-base font-bold text-[#F5EFE6]">
                    {player.passiveName}
                  </div>
                  <p className="text-xs text-[#C4B8A8] leading-relaxed">{player.passiveDesc}</p>
                </div>

                <div className="gothic-plate-inset p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                      <Sparkles className="w-3.5 h-3.5" /> Archetype Skill
                    </span>
                    <ElementInline element={player.powerElement} size={13} />
                  </div>
                  <div className="font-display text-base font-bold text-[#F5EFE6]">
                    {player.powerName}
                  </div>
                  <p className="text-xs text-[#C4B8A8] leading-relaxed">{player.powerDesc}</p>
                  <div className="text-[11px] font-mono-num text-[#9A8E7F] pt-1">
                    Trigger: L1 + R1 / Q ·{' '}
                    {player.powerCooldownRemaining <= 0.05
                      ? 'Ready'
                      : `Recharging ${player.powerCooldownRemaining.toFixed(1)}s`}
                  </div>
                </div>

                <div className="gothic-plate-inset p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#EAE2D6]">Weapon Mod</span>
                    <ElementInline element={player.modElement} size={13} />
                  </div>
                  <div className="font-display text-base font-bold text-[#F5EFE6]">
                    {player.modName}
                  </div>
                  <p className="text-xs text-[#C4B8A8] leading-relaxed">{player.modDesc}</p>
                  <div className="text-[11px] font-mono-num text-[#E4B866] pt-1">
                    Trigger: R1 / G · Charge {player.modCharge}%
                  </div>
                </div>
              </div>

              {/* 5-Element Damage Codex */}
              <div className="gothic-plate-inset p-4 space-y-3">
                <div className="font-display text-sm font-bold tracking-wider text-[#E4B866]">
                  Elemental Afflictions &amp; Symbols
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {ALL_ELEMENTS.map((el) => {
                    const m = ELEMENT_META[el];
                    return (
                      <div key={el} className="gothic-plate-soft p-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <ElementSymbol element={el} size={16} />
                          <span
                            className="font-display text-xs font-bold"
                            style={{ color: m.color }}
                          >
                            {m.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-[#EAE2D6]">
                          {m.effectTitle}
                        </div>
                        <p className="text-[11px] text-[#A39788] leading-snug">
                          {m.effectSummary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'relics' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono-num">
                {[
                  { label: 'Damage', val: `+${hud.squadModSummary.damagePct}%` },
                  { label: 'Fire Rate', val: `+${hud.squadModSummary.fireRatePct}%` },
                  { label: 'Move Speed', val: `+${hud.squadModSummary.moveSpeedPct}%` },
                  { label: 'Crit Chance', val: `+${hud.squadModSummary.critPct}%` },
                  { label: 'Cooldown', val: `-${hud.squadModSummary.cooldownPct}%` },
                  { label: 'Lifesteal', val: `${hud.squadModSummary.lifestealPct} HP/K` },
                ].map((stat) => (
                  <div key={stat.label} className="gothic-plate-inset p-3">
                    <div className="text-[10px] text-[#8E8274]">{stat.label}</div>
                    <div className="text-base font-bold text-[#E4B866] mt-0.5">{stat.val}</div>
                  </div>
                ))}
              </div>

              <div>
                <h3 className="font-display text-sm font-bold tracking-wider text-[#E4B866] mb-3">
                  Bound Relics ({hud.activeRelics.length})
                </h3>
                {hud.activeRelics.length === 0 ? (
                  <div className="gothic-plate-inset p-5 text-xs text-[#A39788]">
                    No relics bound yet. Clear Sector {String(hud.floor).padStart(2, '0')} and enter
                    the Extraction Gate to claim an elemental or tactical relic.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {hud.activeRelics.map((ar) => {
                      const def = RELICS.find((r) => r.id === ar.id);
                      return (
                        <div key={ar.id} className="gothic-plate-inset p-3.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {def?.element && <ElementSymbol element={def.element} size={14} />}
                              <span className="font-display text-sm font-bold text-[#F5EFE6]">
                                {ar.name}
                              </span>
                            </div>
                            <span className="font-mono-num text-xs text-[#E4B866]">
                              ×{ar.count}
                            </span>
                          </div>
                          {def && <p className="text-xs text-[#A39788]">{def.description}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'controls' && (
            <div className="space-y-4">
              {/* Live Controller Trigger Diagnostic */}
              <div className="gothic-plate-inset p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#E4B866]">
                    <Gamepad2 className="w-4 h-4" />
                    <span>Live Controller Trigger Check</span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[#A39788]">
                    {trig?.connected
                      ? `${trig.padName} (${trig.mapping})`
                      : 'Press any button on your controller to detect'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 font-mono-num text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[#C4B8A8]">L2 / LT (Zoom Aim)</span>
                      <span className={trig?.l2Active ? 'text-[#E4B866] font-bold' : 'text-[#8E8274]'}>
                        {Math.round((trig?.l2Value ?? 0) * 100)}%{' '}
                        {trig?.l2Active ? 'ACTIVE' : 'IDLE'}
                      </span>
                    </div>
                    <div className="h-2.5 gothic-plate-soft overflow-hidden">
                      <div
                        className="h-full bg-[#D99B38] transition-[width] duration-75"
                        style={{ width: `${Math.round((trig?.l2Value ?? 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[#C4B8A8]">R2 / RT (Shoot — Hip &amp; ADS)</span>
                      <span className={trig?.r2Active ? 'text-rose-400 font-bold' : 'text-[#8E8274]'}>
                        {Math.round((trig?.r2Value ?? 0) * 100)}%{' '}
                        {trig?.r2Active ? 'FIRING' : 'IDLE'}
                      </span>
                    </div>
                    <div className="h-2.5 gothic-plate-soft overflow-hidden">
                      <div
                        className="h-full bg-rose-600 transition-[width] duration-75"
                        style={{ width: `${Math.round((trig?.r2Value ?? 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="gothic-plate-inset p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#E4B866]">
                    <Gamepad2 className="w-4 h-4" />
                    <span>Controller Combat &amp; Menu Bindings</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {[
                      ['Options / Menu (Start)', 'Pause / Resume Sanctuary (Standard Controller Pause)'],
                      ['R2 / RT', 'Shoot Firearm (Hip-Fire & Aiming) · Swing Melee Primary'],
                      ['L2 / LT', 'Aim Down Sights (Zoom & Tighten Spread)'],
                      ['R1 / RB', 'Weapon Mod (when 100% charged) · Melee Strike (while charging)'],
                      ['L1 / LB', 'Quick Tap: Blood Vial Heal · Hold + R1: Archetype Special'],
                      ['Cross / A', 'Dodge Roll / Backstep / Vault · Menu Confirm'],
                      ['Circle / B', 'Crouch / Sprint-Slide · Menu Back / Resume'],
                      ['Square / X', 'Reload / Interact'],
                      ['Triangle / Y', 'Swap Primary & Sidearm'],
                      ['L3 / R3', 'L3: Sprint · R3: Target Lock-On'],
                      ['D-Pad', 'Up: Flashlight · Left: Melee · Down: Camera · Menus: Navigate'],
                    ].map(([btn, desc]) => (
                      <div
                        key={btn}
                        className="flex items-start justify-between gap-3 py-1 border-b border-[#C4A880]/10"
                      >
                        <span className="font-mono-num font-bold text-[#F5EFE6] shrink-0">
                          {btn}
                        </span>
                        <span className="text-[#A39788] text-right">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="gothic-plate-inset p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#EAE2D6]">
                    <Keyboard className="w-4 h-4 text-[#E4B866]" />
                    <span>Keyboard &amp; Mouse Bindings</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {[
                      ['Left-Click', 'Shoot Firearm (Hold Auto / Tap Semi)'],
                      ['Right-Click', 'Aim Down Sights (Zoom)'],
                      ['W A S D / Shift', 'Move · Sprint'],
                      ['Space / Alt', 'Dodge Roll / Backstep · Vault'],
                      ['Ctrl / Z', 'Crouch / Sprint-Slide'],
                      ['F', 'Melee Strike'],
                      ['R / E', 'Reload · Interact'],
                      ['Q / G / C', 'Q: Archetype Skill · G: Weapon Mod · C: Blood Vial'],
                      ['T / Tab / V', 'T: Flashlight · Tab: Lock-On · V: Camera View'],
                      ['Esc / P', 'Pause Sanctuary'],
                    ].map(([btn, desc]) => (
                      <div
                        key={btn}
                        className="flex items-start justify-between gap-3 py-1 border-b border-[#C4A880]/10"
                      >
                        <span className="font-mono-num font-bold text-[#F5EFE6] shrink-0">
                          {btn}
                        </span>
                        <span className="text-[#A39788] text-right">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Compact Footer Action Bar */}
        <div className="px-4 py-2.5 border-t border-[#C4A880]/18 bg-[#0D0A0E]/92 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              data-gp-focus="true"
              onClick={onToggleMute}
              className="flex items-center gap-1.5 px-2.5 py-1.5 gothic-plate-soft hover:border-[#D99B38]/60 text-[11px] font-medium text-[#EAE2D6] cursor-pointer whitespace-nowrap"
            >
              {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              data-gp-focus="true"
              onClick={onRestart}
              className="flex items-center gap-1.5 px-2.5 py-1.5 gothic-plate-soft hover:border-[#D99B38]/60 text-[11px] font-medium text-[#EAE2D6] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              Restart
            </button>
            <button
              data-gp-focus="true"
              onClick={onExitToMenu}
              className="flex items-center gap-1.5 px-2.5 py-1.5 gothic-plate-soft hover:border-rose-500/60 text-[11px] font-medium text-rose-300 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3 h-3" />
              Lobby
            </button>
          </div>

          <div className="text-[10px] font-mono-num text-[#8E8274]">
            D-Pad: Move · ✕ Select · Options/○ Resume · L1/R1 Tabs
          </div>
        </div>
      </div>
    </div>
  );
};
