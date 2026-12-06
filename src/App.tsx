import { useCallback, useEffect, useRef, useState } from 'react';
import { ArmoryModal } from './components/ArmoryModal';
import { CombatHud } from './components/CombatHud';
import { LobbyOverlay } from './components/LobbyOverlay';
import { soundFX } from './game/audio';
import { CHARACTER_MAP, CHARACTERS } from './game/characters';
import { coopClient } from './game/coopClient';
import { DeadsectorEngine } from './game/GameEngine';
import { BIOMES } from './game/relics';
import { loadSave, writeSave } from './game/storage';
import {
  CoopConnectionStatus,
  CoopRoomState,
  GameHudState,
  InputScheme,
  PersistentSave,
  SquadMemberConfig,
  UnlockToast,
} from './game/types';

const INITIAL_SQUAD: SquadMemberConfig[] = [
  {
    slotIndex: 0,
    active: true,
    characterId: CHARACTERS[0].id,
    inputScheme: 'p1_kb_mouse',
    autoAim: false,
    label: 'Player 1',
  },
  {
    slotIndex: 1,
    active: false,
    characterId: CHARACTERS[1].id,
    inputScheme: 'p2_kb_arrows',
    autoAim: true,
    label: 'Player 2',
  },
  {
    slotIndex: 2,
    active: false,
    characterId: CHARACTERS[2].id,
    inputScheme: 'gamepad_1',
    autoAim: true,
    label: 'Player 3',
  },
  {
    slotIndex: 3,
    active: false,
    characterId: CHARACTERS[3].id,
    inputScheme: 'gamepad_2',
    autoAim: true,
    label: 'Player 4',
  },
];

const SCHEME_ORDER: InputScheme[] = [
  'p1_kb_mouse',
  'p2_kb_arrows',
  'gamepad_0',
  'gamepad_1',
  'gamepad_2',
  'gamepad_3',
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DeadsectorEngine | null>(null);

  const [save, setSave] = useState<PersistentSave>(() => loadSave());
  const [squad, setSquad] = useState<SquadMemberConfig[]>(INITIAL_SQUAD);
  const [armorySlot, setArmorySlot] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [connectedGamepads, setConnectedGamepads] = useState(0);
  const [unlockToast, setUnlockToast] = useState<UnlockToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Real-Time Online Co-op State
  const [displayName, setDisplayName] = useState<string>('Survivor');
  const [coopStatus, setCoopStatus] = useState<CoopConnectionStatus>('offline');
  const [coopRoom, setCoopRoom] = useState<CoopRoomState | null>(null);
  const [coopLocalSlot, setCoopLocalSlot] = useState<number>(0);
  const [coopIsHost, setCoopIsHost] = useState<boolean>(false);
  const [coopError, setCoopError] = useState<string | null>(null);
  const [coopNotice, setCoopNotice] = useState<string | null>(null);

  const [hud, setHud] = useState<GameHudState>({
    phase: 'menu',
    floor: 1,
    wave: 1,
    totalWavesInFloor: 3,
    biome: BIOMES[0],
    enemiesRemaining: 0,
    extractionOpen: false,
    runBioCores: 0,
    totalKills: 0,
    elapsedSeconds: 0,
    isOverShoulder: true,
    shoulderSide: 'right',
    pointerLocked: false,
    hitMarker: 'none',
    crosshairSpread: 12,
    damagePopups: [],
    comicPops: [],
    boss: null,
    lockOnTarget: null,
    players: [],
    draftOptions: [],
    activeRelics: [],
    squadModSummary: {
      damagePct: 0,
      fireRatePct: 0,
      moveSpeedPct: 0,
      critPct: 0,
      cooldownPct: 0,
      lifestealPct: 0,
    },
    bannerText: null,
    eggPrompt: null,
    coopCode: null,
    coopRole: 'offline',
    horrorBloodFlash: 0,
    horrorBlackout: 0,
  });

  const handleRunEnd = useCallback(
    (coresEarned: number, floorReached: number, kills: number) => {
      setSave((prev) => {
        const next: PersistentSave = {
          ...prev,
          bioCores: prev.bioCores + coresEarned,
          bestFloor: Math.max(prev.bestFloor, floorReached),
          totalRuns: prev.totalRuns + 1,
          totalKills: prev.totalKills + kills,
        };
        writeSave(next);
        return next;
      });
    },
    []
  );

  const handleUnlockSecret = useCallback((characterId: string) => {
    const char = CHARACTER_MAP.get(characterId);
    if (!char) return;
    setSave((prev) => {
      if (prev.unlockedCharacterIds.includes(characterId)) return prev;
      const next: PersistentSave = {
        ...prev,
        unlockedCharacterIds: [...prev.unlockedCharacterIds, characterId],
      };
      writeSave(next);
      return next;
    });
    setUnlockToast({
      characterId: char.id,
      name: char.name,
      title: char.title,
      tier: char.unlockTier,
      accentColor: char.visuals.accentColor,
    });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setUnlockToast(null);
    }, 4500);
  }, []);

  const handleIncrementLifetimeStat = useCallback(
    (stat: 'crates' | 'barrels' | 'bosses' | 'kills', delta: number) => {
      setSave((prev) => {
        const next: PersistentSave = {
          ...prev,
          totalCratesSmashed:
            stat === 'crates' ? prev.totalCratesSmashed + delta : prev.totalCratesSmashed,
          totalBarrelsDetonated:
            stat === 'barrels'
              ? prev.totalBarrelsDetonated + delta
              : prev.totalBarrelsDetonated,
          totalBossesSlain:
            stat === 'bosses' ? prev.totalBossesSlain + delta : prev.totalBossesSlain,
          totalKills: stat === 'kills' ? prev.totalKills + delta : prev.totalKills,
        };
        writeSave(next);
        return next;
      });
    },
    []
  );

  // Mount WebGL scene once inside isolated canvasMountRef
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const initialSave = loadSave();
    const engine = new DeadsectorEngine(mount, INITIAL_SQUAD, initialSave, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onRunEnd: handleRunEnd,
      onUnlockSecret: handleUnlockSecret,
      onIncrementLifetimeStat: handleIncrementLifetimeStat,
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [handleRunEnd, handleUnlockSecret, handleIncrementLifetimeStat]);

  // Wire Online Co-op WebSocket Client callbacks cleanly
  useEffect(() => {
    coopClient.setCallbacks({
      onStatusChange: (status) => setCoopStatus(status),
      onError: (msg) => {
        setCoopError(msg);
        setCoopNotice(null);
      },
      onRoomUpdate: (room, meta) => {
        setCoopError(null);
        setCoopRoom(room);
        setCoopLocalSlot(meta.localSlotIndex);
        setCoopIsHost(meta.isHost);
        if (meta.notice) setCoopNotice(meta.notice);
        else if (!room) setCoopNotice(null);

        if (room) {
          setSquad((prev) =>
            prev.map((s) => {
              const m = room.members.find((mem) => mem.slotIndex === s.slotIndex);
              return m ? { ...s, active: true, characterId: m.characterId } : { ...s, active: false };
            })
          );
          if (meta.dropIn) {
            setArmorySlot(null);
            engineRef.current?.startCoopRun(room, meta.localSlotIndex, true);
          } else {
            engineRef.current?.configureCoopSession(
              meta.isHost ? 'host' : 'peer',
              room.code,
              meta.localSlotIndex,
              room.members
            );
          }
        } else {
          engineRef.current?.configureCoopSession('offline', null, 0, []);
        }
      },
      onRunStarted: (room) => {
        setArmorySlot(null);
        setCoopRoom(room);
        engineRef.current?.startCoopRun(room, coopClient.getLocalSlotIndex(), false);
      },
      onReturnedLobby: (room) => {
        setCoopRoom(room);
        engineRef.current?.returnToMenu();
      },
      onPeerDropIn: (peer) => {
        engineRef.current?.handlePeerDropIn({ ...peer, isHost: false });
      },
      onWorldSnapshot: (snapshot) => {
        engineRef.current?.applyWorldSnapshot(snapshot);
      },
      onPlayerState: (slotIndex, state) => {
        engineRef.current?.applyRemotePlayerState(slotIndex, state);
      },
      onCombatEvent: (fromSlot, event) => {
        engineRef.current?.applyRemoteCombatEvent(fromSlot, event);
      },
    });

    return () => {
      coopClient.dispose();
    };
  }, []);

  // Keep engine's save snapshot synced when sandbox/unlocks change
  useEffect(() => {
    engineRef.current?.syncSaveSnapshot(save);
  }, [save]);

  // Poll connected gamepads & allow controller Start button in Lobby to launch run
  useEffect(() => {
    let prevStartPressed = false;
    const pollPads = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let count = 0;
      for (const p of pads) if (p) count++;
      setConnectedGamepads(count);

      if (hud.phase === 'menu' && armorySlot === null) {
        const gp0 = Array.from(pads).find((p) => p && p.connected) ?? pads[0];
        const startPressed = Boolean(gp0?.buttons[9]?.pressed);
        if (startPressed && !prevStartPressed) {
          if (coopRoom) {
            if (coopIsHost) coopClient.startRun();
          } else {
            engineRef.current?.startNewRun();
          }
        }
        prevStartPressed = startPressed;
      }
    };
    pollPads();
    const id = window.setInterval(pollPads, 180);
    window.addEventListener('gamepadconnected', pollPads);
    window.addEventListener('gamepaddisconnected', pollPads);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('gamepadconnected', pollPads);
      window.removeEventListener('gamepaddisconnected', pollPads);
    };
  }, [hud.phase, armorySlot, coopRoom, coopIsHost]);

  const syncSquad = (nextSquad: SquadMemberConfig[]) => {
    setSquad(nextSquad);
    engineRef.current?.updateSquadConfig(nextSquad);
  };

  const handleToggleSlotActive = (slotIndex: number) => {
    if (coopRoom || slotIndex === 0) return;
    const next = squad.map((s) =>
      s.slotIndex === slotIndex ? { ...s, active: !s.active } : s
    );
    syncSquad(next);
  };

  const handleCycleInputScheme = (slotIndex: number) => {
    if (coopRoom) return;
    const next = squad.map((s) => {
      if (s.slotIndex !== slotIndex) return s;
      const idx = SCHEME_ORDER.indexOf(s.inputScheme);
      const nextScheme = SCHEME_ORDER[(idx + 1) % SCHEME_ORDER.length];
      return {
        ...s,
        inputScheme: nextScheme,
        autoAim: nextScheme !== 'p1_kb_mouse' && !nextScheme.startsWith('gamepad'),
      };
    });
    syncSquad(next);
  };

  const handleToggleAutoAim = (slotIndex: number) => {
    if (coopRoom) return;
    const next = squad.map((s) =>
      s.slotIndex === slotIndex ? { ...s, autoAim: !s.autoAim } : s
    );
    syncSquad(next);
  };

  const handleAssignCharacter = (slotIndex: number, characterId: string) => {
    const next = squad.map((s) =>
      s.slotIndex === slotIndex ? { ...s, characterId } : s
    );
    syncSquad(next);
    if (coopRoom && slotIndex === coopLocalSlot) {
      coopClient.updateCharacter(characterId);
    }
  };

  const handleToggleSandbox = () => {
    setSave((prev) => {
      const next = { ...prev, sandboxUnlockAll: !prev.sandboxUnlockAll };
      writeSave(next);
      return next;
    });
  };

  const handleOpenArmory = (slotIndex: number) => {
    setArmorySlot(slotIndex);
    engineRef.current?.setShowcaseCharacter(squad[slotIndex]?.characterId ?? CHARACTERS[0].id);
  };

  const handleCloseArmory = () => {
    setArmorySlot(null);
    engineRef.current?.setShowcaseCharacter(null);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundFX.setMuted(next);
  };

  const handleHostOnlineRoom = () => {
    setCoopError(null);
    const charId = squad[0]?.characterId ?? CHARACTERS[0].id;
    coopClient.hostRoom(displayName.trim() || 'Survivor', charId);
  };

  const handleJoinOnlineRoom = (code: string) => {
    setCoopError(null);
    const charId = squad[0]?.characterId ?? CHARACTERS[0].id;
    coopClient.joinRoom(code, displayName.trim() || 'Survivor', charId);
  };

  const handleLeaveOnlineRoom = () => {
    coopClient.leaveRoom();
    setCoopRoom(null);
    setCoopIsHost(false);
    setCoopLocalSlot(0);
    setCoopNotice(null);
    setCoopError(null);
    syncSquad(INITIAL_SQUAD);
  };

  const handleStartRun = () => {
    if (coopRoom) {
      if (coopIsHost) {
        coopClient.startRun();
      }
      return;
    }
    engineRef.current?.startNewRun();
  };

  const handleReturnToMenu = () => {
    if (coopRoom) {
      if (coopIsHost) {
        coopClient.returnLobby();
      } else {
        handleLeaveOnlineRoom();
      }
    }
    engineRef.current?.returnToMenu();
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090B10]">
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {hud.phase === 'menu' && armorySlot === null && (
        <LobbyOverlay
          save={save}
          squad={squad}
          connectedGamepads={connectedGamepads}
          displayName={displayName}
          coopStatus={coopStatus}
          coopRoom={coopRoom}
          coopLocalSlot={coopLocalSlot}
          coopIsHost={coopIsHost}
          coopError={coopError}
          coopNotice={coopNotice}
          onChangeDisplayName={setDisplayName}
          onHostOnlineRoom={handleHostOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          onLeaveOnlineRoom={handleLeaveOnlineRoom}
          onToggleSlotActive={handleToggleSlotActive}
          onCycleInputScheme={handleCycleInputScheme}
          onToggleAutoAim={handleToggleAutoAim}
          onOpenArmoryForSlot={handleOpenArmory}
          onStartRun={handleStartRun}
        />
      )}

      {hud.phase === 'menu' && armorySlot !== null && (
        <ArmoryModal
          save={save}
          targetSlotIndex={armorySlot}
          assignedCharacterId={squad[armorySlot]?.characterId ?? CHARACTERS[0].id}
          onAssignCharacter={handleAssignCharacter}
          onToggleSandbox={handleToggleSandbox}
          onPreviewCharacter={(id) => engineRef.current?.setShowcaseCharacter(id)}
          onClose={handleCloseArmory}
        />
      )}

      {hud.phase !== 'menu' && (
        <CombatHud
          hud={hud}
          unlockToast={unlockToast}
          muted={muted}
          onToggleMute={handleToggleMute}
          onTogglePause={() => engineRef.current?.togglePause()}
          onSwapWeapon={(slot) => engineRef.current?.swapActiveWeapon(slot)}
          onSelectRelic={(id) => engineRef.current?.selectRelic(id)}
          onRestartRun={handleStartRun}
          onReturnToMenu={handleReturnToMenu}
        />
      )}
    </div>
  );
}

