import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  RotateCcw,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ELEMENT_META } from '../game/elements';
import { GameHudState, PlayerHudSnapshot, UnlockToast } from '../game/types';
import { useGamepadNav } from '../hooks/useGamepadNav';
import { ElementInline, ElementStatusRow, ElementSymbol } from './ElementSymbol';
import { PauseModal } from './PauseModal';

interface CombatHudProps {
  hud: GameHudState;
  unlockToast: UnlockToast | null;
  muted: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onSwapWeapon: (slotIndex: number) => void;
  onSelectRelic: (relicId: string) => void;
  onRestartRun: () => void;
  onReturnToMenu: () => void;
}

const GothicCornerRivets: React.FC = () => (
  <>
    <span className="pointer-events-none absolute top-1.5 left-1.5 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute top-1.5 right-1.5 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
    <span className="pointer-events-none absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rotate-45 border border-[#C4A880]/55 bg-[#2A221D]" />
  </>
);

const GothicVitalsPlate: React.FC<{ p: PlayerHudSnapshot; isHero: boolean }> = ({
  p,
  isHero,
}) => {
  const [trailPct, setTrailPct] = useState(100);
  const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (p.stamina / Math.max(1, p.maxStamina)) * 100));
  const modPct = Math.max(0, Math.min(100, Math.round(p.modCharge)));
  const isMelee = p.maxAmmo === 0;
  const activeElem = p.activeElement ?? 'physical';
  const modElem = p.modElement ?? 'fire';
  const powerElem = p.powerElement ?? 'electric';
  const lowHp = hpPct <= 32 && !p.downed;
  const skillReady = p.powerCooldownRemaining <= 0.05;

  useEffect(() => {
    if (hpPct >= trailPct) {
      setTrailPct(hpPct);
      return;
    }
    const t = window.setTimeout(() => setTrailPct(hpPct), 240);
    return () => window.clearTimeout(t);
  }, [hpPct, trailPct]);

  return (
    <div
      className={`gothic-plate px-2.5 py-1.5 flex flex-col gap-1 ${
        isHero ? 'ring-1 ring-[#C4A880]/20' : 'opacity-90'
      }`}
    >
      {/* Compact Header: Name + HP */}
      <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
        <div className="min-w-0 flex items-center gap-1.5">
          <span
            className="w-1.5 h-1.5 rotate-45 shrink-0"
            style={{ backgroundColor: p.accentColor }}
          />
          <span className="font-display font-bold text-[11px] tracking-wide text-[#EAE2D6] truncate">
            {p.remoteDisplayName ? p.remoteDisplayName : p.name}
          </span>
        </div>
        <div className="font-mono-num text-[11px] shrink-0">
          {p.downed ? (
            <span className="text-rose-400 font-bold">
              DOWN {Math.round(p.reviveProgress * 100)}%
            </span>
          ) : (
            <span className={lowHp ? 'text-rose-400 font-bold' : 'text-[#EAE2D6] font-semibold'}>
              {p.hp}
              <span className="text-[#8E8274]">/{p.maxHp}</span>
            </span>
          )}
        </div>
      </div>

      {/* Slim Inked Health + Stamina Bars */}
      <div className="space-y-1">
        <div className="relative w-full h-2.5 bg-[#08060B] comic-bar-frame overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 comic-halftone-trail transition-[width] duration-300 ease-out"
            style={{ width: `${trailPct}%` }}
          />
          <div
            className="relative h-full transition-[width] duration-100"
            style={{
              width: `${hpPct}%`,
              background: p.downed
                ? 'linear-gradient(90deg, #450a0a 0%, #7f1d1d 100%)'
                : lowHp
                  ? 'linear-gradient(90deg, #7f1d1d 0%, #ef4444 100%)'
                  : 'linear-gradient(90deg, #7f1d1d 0%, #e11d48 100%)',
            }}
          />
          <span className="pointer-events-none absolute inset-y-0 left-1/2 w-[1.5px] bg-[#040307]/80" />
        </div>

        <div className="relative w-full h-1 bg-[#08060B] overflow-hidden">
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${stamPct}%`,
              backgroundColor: p.isSprinting ? '#f59e0b' : '#d9a046',
            }}
          />
        </div>
      </div>

      {/* Compact Weapon + Ammo Row */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="min-w-0 flex items-center gap-1">
          <ElementSymbol element={activeElem} size={12} />
          <span className="truncate text-[#DDD3C6] font-medium">{p.activeWeaponName}</span>
        </div>
        <div className="font-mono-num text-xs font-bold text-[#F5EFE6] shrink-0">
          {isMelee ? (
            <span className="text-[#D99B38] text-[10px]">BLADE</span>
          ) : p.isReloading ? (
            <span className="text-[#D99B38] text-[10px]">
              RLD {Math.round(p.reloadProgress * 100)}%
            </span>
          ) : (
            <span>
              <strong className={p.ammo === 0 ? 'text-rose-400' : 'text-[#F5EFE6]'}>
                {p.ammo}
              </strong>
              <span className="text-[#7D7164] text-[10px]">/{p.maxAmmo}</span>
            </span>
          )}
        </div>
      </div>

      {/* Micro Utility Strip: Vials · Mod · Skill */}
      <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[#C4A880]/12 text-[10px] font-mono-num">
        <div className="flex items-center gap-1" title="Blood Vials (L1 / C)">
          {Array.from({ length: p.maxFlasks }).map((_, idx) => (
            <span
              key={idx}
              className={`w-1.5 h-2 rotate-45 border ${
                idx < p.flasks
                  ? 'bg-rose-500 border-rose-200/80'
                  : 'bg-[#1A151B] border-[#52473E]'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="flex items-center gap-1" title={`Weapon Mod: ${p.modName} (R1 / G)`}>
            <ElementSymbol element={modElem} size={10} />
            <span className={modPct >= 100 ? 'text-[#EAB308] font-bold' : 'text-[#9A8E7F]'}>
              {modPct >= 100 ? 'R1' : `${modPct}%`}
            </span>
          </span>
          <span className="flex items-center gap-1" title={`Skill: ${p.powerName} (L1+R1 / Q)`}>
            <ElementSymbol element={powerElem} size={10} />
            <span className={skillReady ? 'text-sky-300 font-bold' : 'text-[#9A8E7F]'}>
              {skillReady ? 'SKILL' : `${p.powerCooldownRemaining.toFixed(0)}s`}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
};

export const CombatHud: React.FC<CombatHudProps> = ({
  hud,
  unlockToast,
  muted,
  onToggleMute,
  onTogglePause,
  onSwapWeapon,
  onSelectRelic,
  onRestartRun,
  onReturnToMenu,
}) => {
  const [controlsCollapsed, setControlsCollapsed] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [bossTrailPct, setBossTrailPct] = useState(100);
  const draftContainerRef = useRef<HTMLDivElement>(null);
  const gameOverContainerRef = useRef<HTMLDivElement>(null);

  const p1 = hud.players.find((pl) => pl.isLocalControlled) ?? hud.players[0];

  useGamepadNav({
    enabled: hud.phase === 'draft',
    containerRef: draftContainerRef,
  });

  useGamepadNav({
    enabled: hud.phase === 'gameover',
    containerRef: gameOverContainerRef,
    onBack: onReturnToMenu,
  });

  const bossHpPct = hud.boss
    ? Math.max(0, Math.min(100, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100))
    : 100;

  useEffect(() => {
    if (!hud.boss) {
      setBossTrailPct(100);
      return;
    }
    if (bossHpPct >= bossTrailPct) {
      setBossTrailPct(bossHpPct);
      return;
    }
    const t = window.setTimeout(() => setBossTrailPct(bossHpPct), 260);
    return () => window.clearTimeout(t);
  }, [bossHpPct, bossTrailPct, hud.boss]);

  const handleCopyRoomCode = () => {
    if (!hud.coopCode) return;
    navigator.clipboard?.writeText(hud.coopCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const reticleHalf = Math.round(Math.max(8, Math.min(34, hud.crosshairSpread)));
  const hitColor =
    hud.hitMarker === 'weakspot' || hud.hitMarker === 'kill' ? '#fb7185' : '#f5efe6';

  const lowHpRatio = p1 ? p1.hp / Math.max(1, p1.maxHp) : 1;
  const horrorBlood = hud.horrorBloodFlash ?? 0;
  const horrorBlackout = hud.horrorBlackout ?? 0;
  const showBloodVignette =
    hud.phase === 'playing' &&
    Boolean(p1) &&
    (p1!.downed || lowHpRatio <= 0.45 || horrorBlood > 0.02);
  const bloodIntensity = Math.min(
    0.84,
    (p1?.downed
      ? 0.55
      : Math.max(0, Math.min(0.42, (0.45 - lowHpRatio) * 0.95))) +
      horrorBlood * 0.62
  );

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2.5 sm:p-3">
      {showBloodVignette && (
        <div
          className="fixed inset-0 pointer-events-none z-10 transition-opacity duration-75"
          style={{
            background: `radial-gradient(circle at center, rgba(95, 5, 12, ${(horrorBlood * 0.22).toFixed(2)}) 28%, rgba(145, 8, 18, ${bloodIntensity.toFixed(2)}) 100%)`,
          }}
        />
      )}
      {hud.phase === 'playing' && horrorBlackout > 0.03 && (
        <div
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            backgroundColor: `rgba(4, 4, 7, ${Math.min(0.62, horrorBlackout * 0.95).toFixed(2)})`,
          }}
        />
      )}

      {/* Projected World Elemental Damage Numbers & Status Procs */}
      {hud.phase === 'playing' &&
        hud.damagePopups.map((pop) => {
          const alpha = Math.max(0, 1 - pop.age / 0.72);
          const elem = pop.element;
          const hasElem = Boolean(elem && elem !== 'physical');
          const colorHex =
            pop.kind === 'evade'
              ? '#7DD3FC'
              : hasElem
                ? ELEMENT_META[elem!].color
                : pop.kind === 'weakspot'
                  ? '#FB7185'
                  : pop.kind === 'crit'
                    ? '#FBBF24'
                    : '#F5EFE6';

          return (
            <div
              key={pop.id}
              className={`fixed z-20 pointer-events-none -translate-x-1/2 -translate-y-1/2 font-mono-num flex items-center gap-1 whitespace-nowrap drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${
                pop.kind === 'proc'
                  ? 'text-sm font-extrabold tracking-wider'
                  : pop.kind === 'weakspot'
                    ? 'text-base font-extrabold'
                    : pop.kind === 'crit'
                      ? 'text-sm font-bold'
                      : 'text-xs font-semibold'
              }`}
              style={{
                left: `${pop.screenX}%`,
                top: `${pop.screenY}%`,
                opacity: alpha,
                color: colorHex,
              }}
            >
              {hasElem && <ElementSymbol element={elem!} size={pop.kind === 'proc' ? 15 : 12} />}
              {pop.kind === 'evade' ? (
                <span>EVADE!</span>
              ) : pop.kind === 'proc' ? (
                <span>
                  {pop.label}
                  {pop.amount > 0 ? ` ${pop.amount}` : ''}
                </span>
              ) : (
                <span>
                  {pop.amount}
                  {pop.kind === 'weakspot' ? '!' : ''}
                </span>
              )}
            </div>
          );
        })}

      {/* Spider-Verse 3D-Projected Comic Onomatopoeia Starburst Pops (Stepped 12fps Pop Timing) */}
      {hud.phase === 'playing' &&
        (hud.comicPops ?? []).map((cp) => {
          const frac = Math.min(1, cp.age / Math.max(0.1, cp.maxAge));
          // Stepped 12fps comic pop scale curve: snappy overshoot -> hold -> crisp exit
          const steppedFrac = Math.floor(frac * 7) / 7;
          const popScale =
            steppedFrac < 0.18
              ? 1.26
              : steppedFrac < 0.72
                ? 1.0
                : Math.max(0.55, 1.0 - (steppedFrac - 0.72) * 1.4);
          const popAlpha = frac > 0.76 ? Math.max(0, 1 - (frac - 0.76) / 0.24) : 1;

          const burstPoints =
            cp.variant === 'jagged'
              ? '10,22 28,6 42,17 62,3 76,16 98,5 110,19 136,10 128,31 146,42 126,52 134,70 106,62 94,76 74,63 54,75 40,61 16,70 24,49 4,38 22,29'
              : cp.variant === 'scream'
                ? '6,18 24,8 46,15 74,4 100,14 128,6 144,24 134,42 146,58 118,66 94,74 70,64 42,74 18,62 6,46 14,32'
                : cp.variant === 'slash'
                  ? '14,14 138,6 126,38 144,64 10,70 22,38'
                  : '12,26 30,10 52,18 75,6 98,18 122,10 138,28 130,46 140,62 114,66 92,74 70,64 46,74 26,64 8,54 18,38';

          return (
            <div
              key={cp.id}
              className="fixed z-20 pointer-events-none select-none flex items-center justify-center"
              style={{
                left: `${cp.screenX}%`,
                top: `${cp.screenY}%`,
                opacity: popAlpha * 0.88,
                transform: `translate(-50%, -50%) rotate(${cp.tiltDeg.toFixed(1)}deg) scale(${(cp.scale * popScale * 0.72).toFixed(2)})`,
              }}
            >
              <div className="relative flex items-center justify-center px-2.5 py-1">
                <svg
                  viewBox="0 0 150 80"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full overflow-visible"
                  aria-hidden="true"
                >
                  <polygon
                    points={burstPoints}
                    fill="#040307"
                    transform="translate(3, 3)"
                  />
                  <polygon
                    points={burstPoints}
                    fill={cp.bgColor}
                    stroke="#040307"
                    strokeWidth="3.5"
                    strokeLinejoin="miter"
                  />
                </svg>
                <span
                  className="relative comic-pop-text text-xs whitespace-nowrap px-0.5"
                  style={{ color: cp.color }}
                >
                  {cp.text}
                </span>
              </div>
            </div>
          );
        })}

      {/* Over-the-Shoulder Reticle + Hitmarker + Reload Progress */}
      {hud.phase === 'playing' && hud.isOverShoulder && p1 && !p1.downed && (
        <div className="fixed inset-0 pointer-events-none flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            {p1.isGuarding ? (
              <div className="w-10 h-10 rounded-full border-2 border-[#D99B38]/85 flex items-center justify-center bg-[#D99B38]/10">
                <Shield className="w-4 h-4 text-[#E4B866]" />
              </div>
            ) : (
              <div
                className="relative flex items-center justify-center transition-[width,height] duration-75"
                style={{
                  width: `${reticleHalf * 2}px`,
                  height: `${reticleHalf * 2}px`,
                }}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    p1.isAiming
                      ? 'bg-[#E4B866] shadow-[0_0_6px_rgba(228,184,102,0.95)]'
                      : 'bg-[#F5EFE6]/90 shadow-[0_0_4px_rgba(245,239,230,0.75)]'
                  }`}
                />
                <span className="absolute left-1/2 top-0 -translate-x-1/2 w-[1.5px] h-2 bg-[#F5EFE6]/85" />
                <span className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[1.5px] h-2 bg-[#F5EFE6]/85" />
                <span className="absolute top-1/2 left-0 -translate-y-1/2 h-[1.5px] w-2 bg-[#F5EFE6]/85" />
                <span className="absolute top-1/2 right-0 -translate-y-1/2 h-[1.5px] w-2 bg-[#F5EFE6]/85" />
              </div>
            )}

            {hud.hitMarker !== 'none' && (
              <div
                className={`absolute pointer-events-none flex items-center justify-center ${
                  hud.hitMarker === 'kill' ? 'scale-125' : 'scale-100'
                }`}
              >
                <span
                  className="absolute w-3.5 h-[2px] rotate-45 translate-x-[-5px] translate-y-[-5px]"
                  style={{ backgroundColor: hitColor }}
                />
                <span
                  className="absolute w-3.5 h-[2px] -rotate-45 translate-x-[5px] translate-y-[-5px]"
                  style={{ backgroundColor: hitColor }}
                />
                <span
                  className="absolute w-3.5 h-[2px] -rotate-45 translate-x-[-5px] translate-y-[5px]"
                  style={{ backgroundColor: hitColor }}
                />
                <span
                  className="absolute w-3.5 h-[2px] rotate-45 translate-x-[5px] translate-y-[5px]"
                  style={{ backgroundColor: hitColor }}
                />
              </div>
            )}

            {p1.isReloading && (
              <div className="absolute top-8 flex flex-col items-center gap-1">
                <div className="w-16 h-1.5 gothic-plate-inset overflow-hidden">
                  <div
                    className="h-full bg-[#D99B38]"
                    style={{ width: `${Math.round(p1.reloadProgress * 100)}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono-num font-semibold tracking-wider text-[#E4B866]">
                  Reloading
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Target Lock-On Gothic Projection with Active Elemental Status Symbols */}
      {hud.phase === 'playing' && hud.lockOnTarget && (
        <div
          className="fixed z-20 pointer-events-none -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5"
          style={{
            left: `${hud.lockOnTarget.screenX}%`,
            top: `${hud.lockOnTarget.screenY}%`,
          }}
        >
          <div className="flex flex-col items-center gothic-plate-soft px-2.5 py-1 border-rose-900/70">
            <span className="font-display text-[10px] font-bold text-[#F2D5D5] tracking-wider whitespace-nowrap">
              {hud.lockOnTarget.name}
            </span>
            <div className="w-24 h-1.5 gothic-plate-inset overflow-hidden mt-0.5">
              <div
                className="h-full bg-gradient-to-r from-red-900 to-rose-500"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, (hud.lockOnTarget.hp / hud.lockOnTarget.maxHp) * 100)
                  )}%`,
                }}
              />
            </div>
            {hud.lockOnTarget.statuses && hud.lockOnTarget.statuses.length > 0 && (
              <div className="mt-1">
                <ElementStatusRow statuses={hud.lockOnTarget.statuses} compact />
              </div>
            )}
          </div>
          <div className="w-7 h-7 rotate-45 border-2 border-[#D99B38] flex items-center justify-center shadow-[0_0_10px_rgba(217,155,56,0.5)]">
            <div className="w-1.5 h-1.5 bg-[#E4B866]" />
          </div>
        </div>
      )}

      {/* Compact Top Bar + Slim Boss Strip */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="gothic-plate-soft px-2.5 py-1 flex items-center gap-2.5 text-[11px] pointer-events-auto">
            <span className="font-display font-bold text-[#EAE2D6]">
              S{String(hud.floor).padStart(2, '0')}
            </span>
            <span className="text-[#8E8274]">·</span>
            <span className="text-[#EAE2D6] font-medium">
              {hud.extractionOpen
                ? 'Gate Open (N)'
                : `W${hud.wave}/${hud.totalWavesInFloor} · ${hud.enemiesRemaining} Left`}
            </span>
            <span className="text-[#8E8274]">·</span>
            <span className="font-mono-num text-[#C4B8A8]">
              <strong className="text-[#E4B866]">{hud.totalKills}</strong> · {formatTime(hud.elapsedSeconds)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto opacity-80 hover:opacity-100 transition-opacity">
            {hud.coopCode && (
              <button
                onClick={handleCopyRoomCode}
                title="Copy Online Co-op Code"
                className="gothic-plate-soft px-2 py-1 text-[11px] font-mono-num text-emerald-300 hover:text-[#EAE2D6] border-emerald-700/50 flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{hud.coopCode}</span>
              </button>
            )}
            {(hud.phase === 'playing' || hud.phase === 'paused') && (
              <button
                onClick={onTogglePause}
                aria-label={hud.phase === 'paused' ? 'Resume Game' : 'Pause Game'}
                title="Pause (Esc / Options)"
                className="gothic-plate-soft p-1.5 text-[#E4B866] hover:bg-[#2A2017] transition-colors cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
              title={muted ? 'Unmute' : 'Mute'}
              className="gothic-plate-soft p-1.5 text-[#C4B8A8] hover:text-[#EAE2D6] transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onReturnToMenu}
              className="gothic-plate-soft px-2 py-1 text-[11px] font-medium text-[#C4B8A8] hover:text-[#EAE2D6] transition-colors whitespace-nowrap cursor-pointer"
            >
              Lobby
            </button>
          </div>
        </div>

        {/* Slim Boss Health Bar */}
        {hud.boss && hud.phase === 'playing' && (
          <div className="w-full max-w-[420px] mx-auto gothic-plate px-3 py-1.5">
            <div className="flex items-baseline justify-between text-[11px] mb-1">
              <span className="font-display font-bold tracking-wider text-[#F5D0D0] truncate">
                {hud.boss.name}
              </span>
              <span className="font-mono-num text-[#E4B866] font-semibold shrink-0 ml-2">
                {Math.max(0, Math.ceil(hud.boss.hp))}/{Math.ceil(hud.boss.maxHp)}
              </span>
            </div>
            <div className="relative w-full h-2.5 bg-[#08060B] comic-bar-frame overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 comic-halftone-trail transition-[width] duration-300 ease-out"
                style={{ width: `${bossTrailPct}%` }}
              />
              <div
                className="relative h-full transition-[width] duration-100"
                style={{
                  width: `${bossHpPct}%`,
                  background: 'linear-gradient(90deg, #5c0f1d 0%, #e11d48 100%)',
                }}
              />
            </div>
            {hud.boss.statuses && hud.boss.statuses.length > 0 && (
              <div className="mt-1">
                <ElementStatusRow statuses={hud.boss.statuses} compact />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Center Notifications */}
      <div className="flex flex-col items-center gap-1.5 -mt-8">
        {unlockToast && (
          <div className="gothic-plate px-3.5 py-2 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#E4B866] shrink-0" />
            <div>
              <div className="text-[10px] font-semibold text-[#E4B866]">
                {unlockToast.tier} Unlocked
              </div>
              <div className="font-display text-sm font-bold text-[#EAE2D6]">
                {unlockToast.name}
              </div>
            </div>
          </div>
        )}

        {hud.bannerText && hud.phase === 'playing' && (
          <div className="gothic-plate-soft px-4 py-1 text-center">
            <div className="font-display text-sm font-bold text-[#E4B866] tracking-wider">
              {hud.bannerText}
            </div>
          </div>
        )}
      </div>

      {/* Bottom: Compact Corner Vitals (Bottom-Left) + Unobtrusive Controls Toggle (Bottom-Right) */}
      <div className="flex flex-col gap-1.5">
        {hud.eggPrompt && hud.phase === 'playing' && (
          <div className="self-center gothic-plate-soft px-3 py-1 text-[11px] font-semibold text-[#F5D0D0] border-rose-800/60">
            {hud.eggPrompt}
          </div>
        )}

        <div className="flex items-end justify-between gap-2">
          <div
            className={`grid gap-1.5 ${
              hud.players.length === 1
                ? 'grid-cols-1 w-[224px]'
                : hud.players.length === 2
                  ? 'grid-cols-2 w-full max-w-[456px]'
                  : 'grid-cols-2 lg:grid-cols-4 w-full max-w-[820px]'
            }`}
          >
            {hud.players.map((p) => (
              <GothicVitalsPlate key={p.slotIndex} p={p} isHero={Boolean(p.isLocalControlled)} />
            ))}
          </div>

          <div className="pointer-events-auto flex flex-col items-end shrink-0">
            {!controlsCollapsed && (
              <div className="mb-1 max-w-[440px] gothic-plate-soft px-2.5 py-1.5 text-[10px] text-[#C4B8A8] leading-snug">
                <div>
                  <strong className="text-[#EAE2D6]">Pad:</strong> R2 Shoot · L2 Aim · R1 Mod/Melee · L1 Vial · L1+R1 Skill · ✕ Dodge · ○ Slide · □ Reload · △ Swap · Start Pause
                </div>
                <div className="mt-0.5">
                  <strong className="text-[#EAE2D6]">KB:</strong> L-Click Shoot · R-Click Aim · F Melee · Space Roll · R Reload · Q Skill · G Mod · C Vial · Esc Pause
                </div>
              </div>
            )}
            <button
              onClick={() => setControlsCollapsed((v) => !v)}
              className="gothic-plate-soft px-2 py-1 text-[10px] text-[#A39788] hover:text-[#EAE2D6] opacity-70 hover:opacity-100 flex items-center gap-1 whitespace-nowrap cursor-pointer transition-opacity"
            >
              {controlsCollapsed ? (
                <>
                  <ChevronUp className="w-3 h-3" /> Controls
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" /> Hide
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Gothic Pause Sanctuary */}
      {hud.phase === 'paused' && (
        <PauseModal
          hud={hud}
          muted={muted}
          onResume={onTogglePause}
          onToggleMute={onToggleMute}
          onRestart={onRestartRun}
          onExitToMenu={onReturnToMenu}
          onSwapWeapon={onSwapWeapon}
        />
      )}

      {/* Gothic Relic / Elemental Mutator Draft Modal (Controller Navigable) */}
      {hud.phase === 'draft' && (
        <div
          ref={draftContainerRef}
          className="fixed inset-0 z-30 bg-[#070508]/86 flex items-center justify-center p-6 pointer-events-auto"
        >
          <div className="w-full max-w-[880px] gothic-plate gothic-grain p-7">
            <GothicCornerRivets />
            <div className="text-xs text-[#E4B866] font-medium">
              Sector {String(hud.floor).padStart(2, '0')} Cleared · Squad Restored +25% HP &amp; +1 Blood Vial
            </div>
            <h2 className="font-display text-2xl font-bold text-[#EAE2D6] mt-1">
              Claim a Relic for Sector {String(hud.floor + 1).padStart(2, '0')}
            </h2>
            <p className="text-xs text-[#A39788] mt-1">
              Use D-Pad or Left Stick to highlight and press Cross / A (or click) to bind.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
              {hud.draftOptions.map((relic) => (
                <button
                  key={relic.id}
                  data-gp-focus="true"
                  onClick={() => onSelectRelic(relic.id)}
                  className="text-left p-4 gothic-plate-soft hover:border-[#D99B38]/70 transition-all flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                      <span style={{ color: relic.accentColor }}>{relic.category}</span>
                      {relic.element && <ElementInline element={relic.element} size={13} />}
                    </div>
                    <div className="font-display text-lg font-bold text-[#EAE2D6] mt-1.5">
                      {relic.name}
                    </div>
                    <p className="text-xs text-[#C4B8A8] mt-2 leading-relaxed">
                      {relic.description}
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-[#E4B866] pt-2 border-t border-[#C4A880]/15">
                    Bind Relic
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-5 pt-3 border-t border-[#C4A880]/15 text-[11px] font-mono-num text-[#9A8E7F] flex items-center justify-between">
              <span>D-Pad / Left Stick: Move Selection</span>
              <span>Cross / A: Equip Relic</span>
            </div>
          </div>
        </div>
      )}

      {/* Gothic Game Over Modal (Controller Navigable) */}
      {hud.phase === 'gameover' && (
        <div
          ref={gameOverContainerRef}
          className="fixed inset-0 z-30 bg-[#070508]/90 flex items-center justify-center p-6 pointer-events-auto"
        >
          <div className="w-full max-w-[540px] gothic-plate gothic-grain p-7 border-rose-900/50">
            <GothicCornerRivets />
            <div className="text-xs text-rose-400 font-semibold">Squad Overrun</div>
            <h2 className="font-display text-3xl font-bold text-[#EAE2D6] mt-1">
              Fallen in Sector {String(hud.floor).padStart(2, '0')}
            </h2>
            <p className="text-xs text-[#A39788] mt-1">
              Discovered survivors and lifetime feats remain bound to your Armory.
            </p>

            <div className="grid grid-cols-3 gap-3 my-5 py-3.5 border-y border-[#C4A880]/20 font-mono-num">
              <div>
                <div className="text-xs text-[#A39788]">Sector</div>
                <div className="text-xl font-bold text-[#E4B866]">
                  {String(hud.floor).padStart(2, '0')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A39788]">Abominations</div>
                <div className="text-xl font-bold text-[#EAE2D6]">{hud.totalKills}</div>
              </div>
              <div>
                <div className="text-xs text-[#A39788]">Survived</div>
                <div className="text-xl font-bold text-rose-300">
                  {formatTime(hud.elapsedSeconds)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 mb-5">
              {hud.players.map((p) => (
                <div
                  key={p.slotIndex}
                  className="flex items-center justify-between text-xs text-[#C4B8A8] font-mono-num"
                >
                  <span>
                    P{p.slotIndex + 1} · {p.name}
                  </span>
                  <span>
                    {p.kills} Slain · {p.damageDealt} DMG
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <button
                data-gp-focus="true"
                onClick={onRestartRun}
                className="flex-1 py-2.5 px-4 bg-[#9F1239] hover:bg-[#BE123C] text-[#F5EFE6] border border-rose-400/40 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Deploy Again
              </button>
              <button
                data-gp-focus="true"
                onClick={onReturnToMenu}
                className="py-2.5 px-4 gothic-plate-soft hover:bg-[#262028] text-[#EAE2D6] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                Return to Lobby
              </button>
            </div>

            <div className="mt-4 pt-2.5 border-t border-[#C4A880]/15 text-[11px] font-mono-num text-[#9A8E7F] flex items-center justify-between">
              <span>D-Pad: Choose Action</span>
              <span>Cross / A: Confirm · Circle / B: Lobby</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
