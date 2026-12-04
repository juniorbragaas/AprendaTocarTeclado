import { useEffect, useMemo, useRef } from 'react';
import { Music2, Piano } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  buildConcertStageBackdrop,
  drawArticulatedArm,
  drawFourPointStar,
  hexToRgba,
} from '../utils/concertStageArt';
import { FIVE_OCTAVE_KEYS } from '../utils/midiLogic';
import {
  buildPianistNoteEvents,
  evaluatePianistAtTime,
  type PianistNoteEvent,
} from '../utils/pianistLogic';
import { solveTwoBoneIK, type Point2D } from '../utils/stringInstrumentLogic';
import { MultiChannelSelector } from './MultiChannelSelector';

interface PianistVisualizerProps {
  song: ParsedMidiSong | null;
  selectedTrackIds: readonly string[];
  onToggleTrack: (trackId: string) => void;
  onSetAllTracks: (selectAll: boolean) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
  manualActiveMidis?: readonly number[];
  embedded?: boolean;
  hideEmptyOverlay?: boolean;
}

interface HeadNoteParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobblePhase: number;
  size: number;
  rotation: number;
  vRot: number;
  glyph: '♪' | '♫' | '♩' | '𝄞';
  noteName: string;
  color: string;
  life: number;
  maxLife: number;
}

interface StageSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  isStar: boolean;
  color: string;
  life: number;
  maxLife: number;
}

const WHITE_KEYS = FIVE_OCTAVE_KEYS.filter((k) => !k.isBlack);
const BLACK_KEYS = FIVE_OCTAVE_KEYS.filter((k) => k.isBlack);

export function PianistVisualizer({
  song,
  selectedTrackIds,
  onToggleTrack,
  onSetAllTracks,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
  manualActiveMidis = [],
  embedded = false,
  hideEmptyOverlay = false,
}: PianistVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const events = useMemo<PianistNoteEvent[]>(() => {
    if (!song) return [];
    return buildPianistNoteEvents(song.tracks, selectedTrackIds, transpose);
  }, [song, selectedTrackIds, transpose]);

  const headNotesRef = useRef<HeadNoteParticle[]>([]);
  const sparksRef = useRef<StageSpark[]>([]);
  const triggeredUidsRef = useRef<Set<string>>(new Set());
  const smoothLeftPosRef = useRef<number>(0.3);
  const smoothRightPosRef = useRef<number>(0.68);
  const smoothLeftPressRef = useRef<number>(0);
  const smoothRightPressRef = useRef<number>(0);
  const smoothEnergyRef = useRef<number>(0);
  const prevSongTimeRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 460,
    dpr: 1,
  });
  const wakeLoopRef = useRef<() => void>(() => {});

  const stateRef = useRef({
    events,
    currentTime,
    isPlaying,
    getLiveSongTime,
    manualActiveMidis,
  });

  stateRef.current = {
    events,
    currentTime,
    isPlaying,
    getLiveSongTime,
    manualActiveMidis,
  };

  useEffect(() => {
    triggeredUidsRef.current.clear();
    headNotesRef.current = [];
    sparksRef.current = [];
    wakeLoopRef.current();
  }, [events]);

  useEffect(() => {
    wakeLoopRef.current();
  }, [currentTime, isPlaying, manualActiveMidis]);

  // Mount-once high-FPS Canvas 2D concert pianist stage renderer
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let rafId: number | null = null;
    let backdropCanvas: HTMLCanvasElement | null = null;

    const syncCanvasDimensions = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(120, Math.floor(rect.width));
      const height = Math.max(90, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.floor(width * dpr);
      const pixelH = Math.floor(height * dpr);

      if (canvas.width !== pixelW || canvas.height !== pixelH || !backdropCanvas) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        backdropCanvas = buildConcertStageBackdrop(width, height, dpr, { mode: 'stage' });
      }
      sizeRef.current = { width, height, dpr };
    };

    const spawnHeadNoteBurst = (ev: PianistNoteEvent, headCenter: Point2D, unit: number) => {
      const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.75;
      const spawnR = unit * 0.072;
      const sx = headCenter.x + Math.cos(angle) * spawnR;
      const sy = headCenter.y - unit * 0.012 + Math.sin(angle) * spawnR * 0.65;
      const speed = unit * (0.115 + ev.velocity * 0.08);

      if (headNotesRef.current.length < 34) {
        headNotesRef.current.push({
          x: sx,
          y: sy,
          vx: Math.cos(angle) * speed * 1.05,
          vy: -Math.abs(Math.sin(angle) * speed * 0.72) - unit * 0.028,
          wobblePhase: Math.random() * Math.PI * 2,
          size: unit * (0.044 + ev.velocity * 0.018),
          rotation: (Math.random() - 0.5) * 0.28,
          vRot: (Math.random() - 0.5) * 0.45,
          glyph: ev.glyph,
          noteName: ev.noteName,
          color: ev.color,
          life: 0,
          maxLife: 1.4 + Math.random() * 0.55,
        });
      }

      const sparkPalette = [ev.color, '#FDE68A', '#EC4899', '#38BDF8', '#FFFFFF'];
      for (let i = 0; i < 4; i++) {
        if (sparksRef.current.length > 130) break;
        const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.0;
        const spSpeed = unit * (0.11 + Math.random() * 0.22);
        sparksRef.current.push({
          x: headCenter.x + Math.cos(a) * unit * 0.055,
          y: headCenter.y + Math.sin(a) * unit * 0.045,
          vx: Math.cos(a) * spSpeed,
          vy: Math.sin(a) * spSpeed - unit * 0.04,
          size: 1.8 + Math.random() * 3.8,
          isStar: i % 2 === 0,
          color: sparkPalette[i % sparkPalette.length],
          life: 0,
          maxLife: 0.6 + Math.random() * 0.6,
        });
      }
    };

    const drawFrame = (nowMs: number) => {
      if (disposed) return;
      rafId = null;

      const dt =
        lastFrameMsRef.current > 0
          ? Math.min(0.05, Math.max(0.002, (nowMs - lastFrameMsRef.current) / 1000))
          : 0.016;
      lastFrameMsRef.current = nowMs;

      const {
        events: noteEvents,
        currentTime: propTime,
        isPlaying: playing,
        getLiveSongTime: readLiveTime,
        manualActiveMidis: manualMidis,
      } = stateRef.current;

      const liveTime = playing ? readLiveTime() : propTime;
      const jumped =
        liveTime < prevSongTimeRef.current - 0.05 ||
        liveTime > prevSongTimeRef.current + 0.5;
      if (jumped) {
        triggeredUidsRef.current.clear();
        headNotesRef.current = [];
        sparksRef.current = [];
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = evaluatePianistAtTime(noteEvents, liveTime, manualMidis);

      // Smooth spring-damped two-hand gliding along keyboard
      const handLerp = 1 - Math.exp(-dt * 16);
      smoothLeftPosRef.current += (snap.targetLeftHandPos - smoothLeftPosRef.current) * handLerp;
      smoothRightPosRef.current += (snap.targetRightHandPos - smoothRightPosRef.current) * handLerp;
      smoothLeftPressRef.current +=
        (snap.leftPressImpulse - smoothLeftPressRef.current) * (1 - Math.exp(-dt * 24));
      smoothRightPressRef.current +=
        (snap.rightPressImpulse - smoothRightPressRef.current) * (1 - Math.exp(-dt * 24));
      smoothEnergyRef.current +=
        (snap.energy - smoothEnergyRef.current) * (1 - Math.exp(-dt * 10));

      const cx = width * 0.5;
      const floorY = height * 0.895;
      const unit = Math.min(height * 0.88, width * 0.72);
      const phaseSec = playing ? nowMs * 0.001 : liveTime;

      // Subtle rock pianist groove sway & head nod synced to energy
      const swayX = Math.sin(phaseSec * 3.0) * unit * 0.009 * (0.2 + smoothEnergyRef.current);
      const grooveBob = Math.abs(Math.sin(phaseSec * 3.0)) * unit * 0.007 * smoothEnergyRef.current;
      const headNod = Math.sin(phaseSec * 6.0) * 0.055 * smoothEnergyRef.current;

      // 1. BLIT SHARED CONCERT STAGE BACKDROP + DYNAMIC LIVE PULSE
      if (backdropCanvas) {
        ctx.drawImage(backdropCanvas, 0, 0, width, height);
      } else {
        ctx.fillStyle = '#07091B';
        ctx.fillRect(0, 0, width, height);
      }

      if (smoothEnergyRef.current > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulseR = unit * (0.35 + smoothEnergyRef.current * 0.16);
        const pg = ctx.createRadialGradient(cx, height * 0.45, 6, cx, height * 0.45, pulseR);
        pg.addColorStop(0, hexToRgba(snap.primaryColor, smoothEnergyRef.current * 0.24));
        pg.addColorStop(0.55, hexToRgba('#EC4899', smoothEnergyRef.current * 0.1));
        pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(cx, height * 0.45, pulseR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Key anatomical anchors (matching Guitarra & Baixo scale!)
      const hipCenter: Point2D = { x: cx + swayX * 0.4, y: floorY - unit * 0.37 + grooveBob };
      const torsoTop: Point2D = { x: cx + swayX * 0.9, y: floorY - unit * 0.625 + grooveBob };
      const leftShoulder: Point2D = { x: torsoTop.x - unit * 0.095, y: torsoTop.y + unit * 0.032 };
      const rightShoulder: Point2D = { x: torsoTop.x + unit * 0.095, y: torsoTop.y + unit * 0.032 };
      const headCenter: Point2D = {
        x: torsoTop.x + swayX * 0.3,
        y: torsoTop.y - unit * 0.088 + grooveBob * 0.4,
      };

      const leftFoot: Point2D = { x: cx - unit * 0.12, y: floorY - unit * 0.01 };
      const rightFoot: Point2D = { x: cx + unit * 0.105, y: floorY - unit * 0.014 };
      const leftKnee: Point2D = { x: cx - unit * 0.095, y: floorY - unit * 0.185 };
      const rightKnee: Point2D = { x: cx + unit * 0.095, y: floorY - unit * 0.19 };

      // Spawn floating musical notes around pianist's head
      let spawnedCount = 0;
      for (let i = 0; i < noteEvents.length; i++) {
        const ev = noteEvents[i];
        if (ev.time > liveTime + 0.02) break;
        if (ev.time >= liveTime - 0.1 && !triggeredUidsRef.current.has(ev.uid)) {
          triggeredUidsRef.current.add(ev.uid);
          if (spawnedCount < 2) {
            spawnHeadNoteBurst(ev, headCenter, unit);
            spawnedCount += 1;
          }
        }
      }

      // Keyboard deck geometry (centered in front of pianist, wide enough for expressive two-hand play)
      const kbWidth = Math.min(width * 0.74, unit * 0.86);
      const kbLeftX = cx - kbWidth * 0.5;
      const kbRightX = cx + kbWidth * 0.5;
      const kbTopY = floorY - unit * 0.405;
      const kbKeyBedH = unit * 0.056;
      const kbFrontH = unit * 0.034;

      const rimWarm = 'rgba(248, 175, 132, 0.62)';
      const rimRose = 'rgba(244, 114, 182, 0.50)';
      const rimCyan = 'rgba(125, 211, 252, 0.58)';

      // 2. SOFT FLOOR REFLECTION UNDER BOOTS & STAND
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = '#03040A';
      ctx.beginPath();
      ctx.ellipse(cx, floorY + unit * 0.022, kbWidth * 0.36, unit * 0.022, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3. DRAW PIANIST LEGS & BOOTS BEHIND KEYBOARD STAND (seamless articulated silhouette)
      drawArticulatedArm(
        ctx,
        { x: hipCenter.x - unit * 0.044, y: hipCenter.y },
        leftKnee,
        { x: leftFoot.x, y: leftFoot.y - unit * 0.012 },
        unit * 0.044,
        unit * 0.032,
        unit * 0.022,
        rimWarm
      );
      drawArticulatedArm(
        ctx,
        { x: hipCenter.x + unit * 0.044, y: hipCenter.y },
        rightKnee,
        { x: rightFoot.x, y: rightFoot.y - unit * 0.012 },
        unit * 0.044,
        unit * 0.032,
        unit * 0.022,
        rimRose
      );

      // Boots + subtle sustain pedal under right foot
      ctx.fillStyle = '#04040A';
      ctx.strokeStyle = rimWarm;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.ellipse(leftFoot.x - unit * 0.008, leftFoot.y - unit * 0.004, unit * 0.032, unit * 0.016, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = rimRose;
      ctx.beginPath();
      ctx.ellipse(rightFoot.x + unit * 0.008, rightFoot.y - unit * 0.004, unit * 0.032, unit * 0.016, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Sustain pedal box glinting on stage floor
      const pedalPressed = smoothEnergyRef.current > 0.25 ? unit * 0.004 : 0;
      ctx.beginPath();
      ctx.roundRect(rightFoot.x - unit * 0.012, floorY - unit * 0.016 + pedalPressed, unit * 0.044, unit * 0.014, 2);
      ctx.fillStyle = '#070712';
      ctx.fill();
      ctx.strokeStyle = smoothEnergyRef.current > 0.25 ? snap.primaryColor : rimWarm;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // 4. DRAW TORSO & JACKET SILHOUETTE BEHIND KEYBOARD
      ctx.beginPath();
      ctx.moveTo(leftShoulder.x - unit * 0.016, leftShoulder.y - unit * 0.008);
      ctx.quadraticCurveTo(torsoTop.x, torsoTop.y - unit * 0.018, rightShoulder.x + unit * 0.016, rightShoulder.y - unit * 0.008);
      ctx.lineTo(rightShoulder.x + unit * 0.036, rightShoulder.y + unit * 0.072);
      ctx.quadraticCurveTo(hipCenter.x + unit * 0.082, hipCenter.y - unit * 0.06, hipCenter.x + unit * 0.078, hipCenter.y + unit * 0.015);
      ctx.lineTo(hipCenter.x - unit * 0.078, hipCenter.y + unit * 0.015);
      ctx.quadraticCurveTo(hipCenter.x - unit * 0.082, hipCenter.y - unit * 0.06, leftShoulder.x - unit * 0.036, leftShoulder.y + unit * 0.072);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimWarm;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Neck
      ctx.beginPath();
      ctx.moveTo(torsoTop.x - unit * 0.022, torsoTop.y + unit * 0.01);
      ctx.lineTo(headCenter.x - unit * 0.022, headCenter.y + unit * 0.042);
      ctx.lineTo(headCenter.x + unit * 0.022, headCenter.y + unit * 0.042);
      ctx.lineTo(torsoTop.x + unit * 0.022, torsoTop.y + unit * 0.01);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();

      // 5. DRAW HEAD & EXPRESSIVE CONCERT PIANIST HAIR SILHOUETTE
      ctx.save();
      ctx.translate(headCenter.x, headCenter.y);
      ctx.rotate(headNod);

      if (smoothEnergyRef.current > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const hg = ctx.createRadialGradient(0, -unit * 0.02, unit * 0.02, 0, -unit * 0.02, unit * 0.145);
        hg.addColorStop(0, hexToRgba(snap.primaryColor, smoothEnergyRef.current * 0.34));
        hg.addColorStop(0.6, hexToRgba('#F59E0B', smoothEnergyRef.current * 0.12));
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(0, -unit * 0.02, unit * 0.145, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Head oval
      ctx.beginPath();
      ctx.ellipse(0, unit * 0.008, unit * 0.036, unit * 0.046, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.68)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Swept concert pianist hair silhouette (dynamic pompadour/wave crown distinct from guitarist & bassist)
      ctx.beginPath();
      ctx.moveTo(-unit * 0.04, unit * 0.016);
      ctx.quadraticCurveTo(-unit * 0.058, -unit * 0.016, -unit * 0.046, -unit * 0.046);
      ctx.quadraticCurveTo(-unit * 0.034, -unit * 0.078, unit * 0.006, -unit * 0.082);
      ctx.quadraticCurveTo(unit * 0.046, -unit * 0.084, unit * 0.056, -unit * 0.044);
      ctx.quadraticCurveTo(unit * 0.062, -unit * 0.016, unit * 0.04, unit * 0.014);
      ctx.quadraticCurveTo(unit * 0.038, -unit * 0.018, unit * 0.02, -unit * 0.028);
      ctx.quadraticCurveTo(-unit * 0.005, -unit * 0.036, -unit * 0.028, -unit * 0.022);
      ctx.quadraticCurveTo(-unit * 0.04, -unit * 0.008, -unit * 0.04, unit * 0.016);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.72)';
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // Subtle rim hair shine
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.45)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.028, -unit * 0.05);
      ctx.quadraticCurveTo(unit * 0.005, -unit * 0.07, unit * 0.036, -unit * 0.048);
      ctx.stroke();
      ctx.restore();

      // 6. DRAW DOUBLE-X CONCERT KEYBOARD STAND
      const standTopY = kbTopY + kbKeyBedH + kbFrontH * 0.5;
      const standLeftTop = { x: cx - kbWidth * 0.28, y: standTopY };
      const standRightTop = { x: cx + kbWidth * 0.28, y: standTopY };
      const standLeftBot = { x: cx - kbWidth * 0.31, y: floorY - unit * 0.006 };
      const standRightBot = { x: cx + kbWidth * 0.31, y: floorY - unit * 0.006 };

      const drawStandBar = (a: Point2D, b: Point2D, rim: string) => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = '#05050D';
        ctx.lineWidth = Math.max(5, unit * 0.022);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.35;
        ctx.stroke();
      };

      drawStandBar(standLeftTop, standRightBot, 'rgba(248, 175, 132, 0.55)');
      drawStandBar(standRightTop, standLeftBot, 'rgba(125, 211, 252, 0.50)');

      // Central X-stand pivot hub
      const pivotY = (standTopY + floorY) * 0.5;
      ctx.beginPath();
      ctx.arc(cx, pivotY, unit * 0.014, 0, Math.PI * 2);
      ctx.fillStyle = '#060612';
      ctx.fill();
      ctx.strokeStyle = rimWarm;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // 7. DRAW SILHOUETTED CONCERT STAGE PIANO & LIVE ILLUMINATED 5-OCTAVE KEYBED
      const cheekW = kbWidth * 0.045;
      const keysStartX = kbLeftX + cheekW;
      const keysSpanW = kbWidth - cheekW * 2;
      const keysTopY = kbTopY + unit * 0.018;
      const keysH = kbKeyBedH - unit * 0.016;

      // Top back control deck of the stage keyboard
      ctx.beginPath();
      ctx.roundRect(kbLeftX - unit * 0.006, kbTopY - unit * 0.006, kbWidth + unit * 0.012, kbKeyBedH + kbFrontH + unit * 0.008, 6);
      ctx.fillStyle = '#05050D';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.80)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Subtle glowing control panel accents along top rim
      ctx.beginPath();
      ctx.moveTo(keysStartX + unit * 0.02, kbTopY + unit * 0.006);
      ctx.lineTo(keysStartX + keysSpanW - unit * 0.02, kbTopY + unit * 0.006);
      ctx.strokeStyle = smoothEnergyRef.current > 0.15 ? hexToRgba(snap.primaryColor, 0.65) : 'rgba(125, 211, 252, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Left pitch/mod wheel accents
      for (let w = 0; w < 2; w++) {
        ctx.beginPath();
        ctx.roundRect(
          kbLeftX + cheekW * (0.24 + w * 0.34),
          keysTopY + keysH * 0.2,
          cheekW * 0.22,
          keysH * 0.62,
          1.5
        );
        ctx.fillStyle = '#141729';
        ctx.fill();
        ctx.strokeStyle = rimCyan;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }

      // Build quick lookup map of active keys for live neon illumination
      const activeKeyByMidi = new Map<number, (typeof snap.activeKeys)[number]>();
      for (const ak of snap.activeKeys) {
        activeKeyByMidi.set(ak.midi, ak);
      }

      // White Keys Silhouette Strip (36 keys)
      for (const wk of WHITE_KEYS) {
        const kx = keysStartX + (wk.leftPercent / 100) * keysSpanW;
        const kw = Math.max(1.5, (wk.widthPercent / 100) * keysSpanW - 0.8);
        const active = activeKeyByMidi.get(wk.midi);

        if (active) {
          ctx.fillStyle = active.color;
          ctx.fillRect(kx, keysTopY, kw, keysH);
          // Crisp hot highlight core
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fillRect(kx + kw * 0.18, keysTopY + 1, kw * 0.64, keysH * 0.72);
        } else {
          ctx.fillStyle = 'rgba(226, 232, 244, 0.84)';
          ctx.fillRect(kx, keysTopY, kw, keysH);
        }
      }

      // Black Keys Silhouette Strip (25 keys)
      for (const bk of BLACK_KEYS) {
        const kx = keysStartX + (bk.leftPercent / 100) * keysSpanW;
        const kw = Math.max(1.2, (bk.widthPercent / 100) * keysSpanW);
        const bh = keysH * 0.6;
        const active = activeKeyByMidi.get(bk.midi);

        if (active) {
          ctx.fillStyle = active.color;
          ctx.fillRect(kx, keysTopY, kw, bh);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 0.7;
          ctx.strokeRect(kx, keysTopY, kw, bh);
        } else {
          ctx.fillStyle = '#06060E';
          ctx.fillRect(kx, keysTopY, kw, bh);
        }
      }

      // Luminous upward light bloom rising directly off every active pressed key!
      if (snap.activeKeys.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const ak of snap.activeKeys) {
          const ax = keysStartX + ak.keyPos * keysSpanW;
          const beamH = unit * (0.09 + ak.velocity * 0.08);
          const bg = ctx.createRadialGradient(ax, keysTopY + keysH * 0.35, 1, ax, keysTopY, beamH);
          bg.addColorStop(0, '#FFFFFF');
          bg.addColorStop(0.28, hexToRgba(ak.color, 0.82));
          bg.addColorStop(1, hexToRgba(ak.color, 0));
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(ax, keysTopY + keysH * 0.2, beamH * 0.68, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Lower front lip bevel of keyboard chassis
      ctx.beginPath();
      ctx.moveTo(kbLeftX, keysTopY + keysH + 1);
      ctx.lineTo(kbRightX, keysTopY + keysH + 1);
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // 8. DRAW SEAMLESSLY CONNECTED 2-BONE IK LEFT & RIGHT ARMS + HANDS PLAYING THE KEYS!
      const leftHandTarget: Point2D = {
        x: keysStartX + smoothLeftPosRef.current * keysSpanW,
        y: keysTopY + keysH * 0.34 + smoothLeftPressRef.current * unit * 0.012,
      };
      const rightHandTarget: Point2D = {
        x: keysStartX + smoothRightPosRef.current * keysSpanW,
        y: keysTopY + keysH * 0.34 + smoothRightPressRef.current * unit * 0.012,
      };

      const upperArmLen = unit * 0.165;
      const lowerArmLen = unit * 0.175;
      // Left arm bends elbow outward-left (+1); Right arm bends elbow outward-right (-1)
      const leftArmIK = solveTwoBoneIK(leftShoulder, leftHandTarget, upperArmLen, lowerArmLen, 1);
      const rightArmIK = solveTwoBoneIK(rightShoulder, rightHandTarget, upperArmLen, lowerArmLen, -1);

      drawArticulatedArm(
        ctx,
        leftShoulder,
        leftArmIK.elbow,
        leftArmIK.hand,
        unit * 0.029,
        unit * 0.022,
        unit * 0.015,
        rimWarm
      );
      drawArticulatedArm(
        ctx,
        rightShoulder,
        rightArmIK.elbow,
        rightArmIK.hand,
        unit * 0.029,
        unit * 0.022,
        unit * 0.015,
        rimRose
      );

      // Stylized playing hands & arched fingers over the pressed keys
      const drawPianoHand = (handPt: Point2D, press: number, rim: string, mirror: 1 | -1) => {
        ctx.save();
        ctx.translate(handPt.x, handPt.y);
        ctx.beginPath();
        ctx.ellipse(0, -unit * 0.005, unit * 0.022, unit * 0.012, mirror * 0.08, 0, Math.PI * 2);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = press > 0.25 ? snap.primaryColor : rim;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // 4 fingers poised/pressing onto keys
        for (let f = 0; f < 4; f++) {
          const fx = (f - 1.5) * unit * 0.01;
          const dip = f === 1 || f === 2 ? press * unit * 0.008 : 0;
          ctx.beginPath();
          ctx.roundRect(fx - unit * 0.0036, -unit * 0.002 + dip, unit * 0.0072, unit * 0.018, 2.5);
          ctx.fillStyle = '#04040A';
          ctx.fill();
          ctx.strokeStyle = press > 0.25 && f === 1 ? snap.primaryColor : rim;
          ctx.lineWidth = 1.05;
          ctx.stroke();
        }
        ctx.restore();
      };

      drawPianoHand(leftArmIK.hand, smoothLeftPressRef.current, rimWarm, 1);
      drawPianoHand(rightArmIK.hand, smoothRightPressRef.current, rimRose, -1);

      // 9. UPDATE & DRAW FLOATING MUSICAL NOTES & 4-POINT SPARKS AROUND PIANIST'S HEAD!
      const simDt = playing ? dt : 0;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        if (simDt > 0) {
          sp.life += simDt;
          if (sp.life >= sp.maxLife) {
            sparksRef.current.splice(i, 1);
            continue;
          }
          sp.x += sp.vx * simDt;
          sp.y += sp.vy * simDt;
        }
        const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
        if (sp.isStar) {
          drawFourPointStar(ctx, sp.x, sp.y, sp.size * (0.65 + alpha * 0.5), sp.color, alpha * 0.9);
        } else {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(sp.color, alpha * 0.85);
          ctx.fill();
        }
      }

      for (let i = headNotesRef.current.length - 1; i >= 0; i--) {
        const nt = headNotesRef.current[i];
        if (simDt > 0) {
          nt.life += simDt;
          if (nt.life >= nt.maxLife) {
            headNotesRef.current.splice(i, 1);
            continue;
          }
          nt.x += nt.vx * simDt + Math.sin(nt.life * 5.2 + nt.wobblePhase) * unit * 0.015 * simDt;
          nt.y += nt.vy * simDt;
          nt.vx *= Math.pow(0.75, simDt);
          nt.rotation += nt.vRot * simDt;
        }

        const progress = nt.life / nt.maxLife;
        const fadeIn = Math.min(1, progress / 0.14);
        const fadeOut = progress > 0.62 ? Math.max(0, 1 - (progress - 0.62) / 0.38) : 1;
        const alpha = fadeIn * fadeOut;
        const scalePop = 0.6 + fadeIn * 0.48 + progress * 0.14;

        ctx.save();
        ctx.translate(nt.x, nt.y);
        ctx.rotate(nt.rotation);
        ctx.scale(scalePop, scalePop);

        const haloR = nt.size * 1.05;
        const ng = ctx.createRadialGradient(0, 0, 2, 0, 0, haloR);
        ng.addColorStop(0, hexToRgba(nt.color, alpha * 0.78));
        ng.addColorStop(1, hexToRgba(nt.color, 0));
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = `700 ${Math.round(nt.size)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = hexToRgba(nt.color, alpha * 0.96);
        ctx.strokeText(nt.glyph, 0, 0);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.96})`;
        ctx.fillText(nt.glyph, 0, 0);

        ctx.font = `700 ${Math.max(10, Math.round(nt.size * 0.3))}px "JetBrains Mono", monospace`;
        ctx.fillStyle = hexToRgba(nt.color, alpha * 0.98);
        ctx.fillText(nt.noteName, 0, nt.size * 0.56);

        ctx.restore();
      }
      ctx.restore();

      const handSettling =
        Math.abs(snap.targetLeftHandPos - smoothLeftPosRef.current) > 0.005 ||
        Math.abs(snap.targetRightHandPos - smoothRightPosRef.current) > 0.005 ||
        Math.abs(snap.energy - smoothEnergyRef.current) > 0.008;

      if (playing || handSettling) {
        rafId = requestAnimationFrame(drawFrame);
      } else {
        lastFrameMsRef.current = 0;
      }
    };

    const scheduleFrame = () => {
      if (disposed || rafId !== null) return;
      rafId = requestAnimationFrame(drawFrame);
    };

    wakeLoopRef.current = scheduleFrame;

    syncCanvasDimensions();
    const ro = new ResizeObserver(() => {
      syncCanvasDimensions();
      scheduleFrame();
    });
    ro.observe(container);
    scheduleFrame();

    return () => {
      disposed = true;
      wakeLoopRef.current = () => {};
      ro.disconnect();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <section
      aria-label="Apresentação visual automática do Pianista no palco"
      data-testid="pianist-section"
      data-selected-tracks={selectedTrackIds.join(',')}
      className={
        embedded
          ? 'flex-1 min-h-0 h-full w-full flex flex-col bg-[#060818] relative overflow-hidden'
          : 'flex-1 min-h-0 flex flex-col bg-[#060818] border-t border-[#242934] relative overflow-hidden'
      }
    >
      {!embedded && (
        <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#0B0D14] flex flex-wrap items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Piano className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
              Piano · Palco ao Vivo
            </span>
            <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
              5 oitavas iluminadas · {selectedTrackIds.length}{' '}
              {selectedTrackIds.length === 1 ? 'canal ativo' : 'canais ativos'}
            </span>
          </div>

          {song && song.tracks.length > 0 && (
            <MultiChannelSelector
              id="pianist-channel-select"
              label="Canais no Piano"
              ariaLabel="Selecionar um ou mais canais exibidos no modelo Piano"
              tracks={song.tracks}
              selectedTrackIds={selectedTrackIds}
              onToggleTrack={onToggleTrack}
              onSetAllTracks={onSetAllTracks}
            />
          )}
        </div>
      )}

      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <canvas
          ref={canvasRef}
          data-testid="pianist-canvas"
          className="block w-full h-full"
        />

        {!song && !embedded && !hideEmptyOverlay && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#0B0D18]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Visualização Piano ao Vivo no Palco
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou toque as teclas abaixo para acompanhar o pianista e as teclas iluminadas em tempo real.
              </p>
              <button
                type="button"
                onClick={onLoadExample}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap"
              >
                <Music2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Carregar Música Exemplo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
