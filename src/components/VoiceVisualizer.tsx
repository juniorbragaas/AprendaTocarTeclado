import { useEffect, useMemo, useRef } from 'react';
import { Mic, Music2 } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  buildVoiceNoteEvents,
  evaluateVoiceAtTime,
  type VoiceNoteEvent,
} from '../utils/voiceVisualizerLogic';

interface VoiceVisualizerProps {
  song: ParsedMidiSong | null;
  selectedTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
  embedded?: boolean;
}

interface FloatingVoiceNote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobblePhase: number;
  wobbleAmp: number;
  size: number;
  rotation: number;
  vRot: number;
  glyph: '♪' | '♫' | '♩' | '𝄞';
  noteName: string;
  color: string;
  life: number;
  maxLife: number;
}

interface VoiceSparkle {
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

interface BgStar {
  nx: number;
  ny: number;
  size: number;
  phase: number;
  color: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(236, 72, 153, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const BG_STARS: BgStar[] = Array.from({ length: 58 }, (_, i) => {
  // Deterministic crisp cosmic bokeh distribution
  const s1 = Math.sin(i * 12.9898) * 43758.5453;
  const s2 = Math.sin(i * 78.233 + 1.7) * 29431.1234;
  const palette = ['#38BDF8', '#EC4899', '#A855F7', '#FDE68A', '#FFFFFF'];
  return {
    nx: s1 - Math.floor(s1),
    ny: s2 - Math.floor(s2),
    size: 1.1 + (i % 4) * 0.65,
    phase: i * 0.9,
    color: palette[i % palette.length],
  };
});

export function VoiceVisualizer({
  song,
  selectedTrackId,
  onSelectTrack,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
  embedded = false,
}: VoiceVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const voiceData = useMemo(() => {
    if (!song) return { events: [] as VoiceNoteEvent[], minMidi: 48, maxMidi: 72 };
    return buildVoiceNoteEvents(song.tracks, selectedTrackId, transpose);
  }, [song, selectedTrackId, transpose]);

  // Persistent animation refs (never wiped by React renders)
  const notesRef = useRef<FloatingVoiceNote[]>([]);
  const sparklesRef = useRef<VoiceSparkle[]>([]);
  const triggeredUidsRef = useRef<Set<string>>(new Set());
  const smoothMouthRef = useRef<number>(0);
  const smoothEnergyRef = useRef<number>(0);
  const smoothPitchRef = useRef<number>(0.5);
  const prevSongTimeRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 460,
    dpr: 1,
  });

  const wakeLoopRef = useRef<() => void>(() => {});

  const stateRef = useRef({
    voiceData,
    currentTime,
    isPlaying,
    getLiveSongTime,
  });

  stateRef.current = {
    voiceData,
    currentTime,
    isPlaying,
    getLiveSongTime,
  };

  // Clean reset when song, selected channel, or transpose changes
  useEffect(() => {
    notesRef.current = [];
    sparklesRef.current = [];
    triggeredUidsRef.current.clear();
    smoothMouthRef.current = 0;
    smoothEnergyRef.current = 0;
    prevSongTimeRef.current = stateRef.current.getLiveSongTime();
    wakeLoopRef.current();
  }, [voiceData]);

  // Wake canvas immediately on play/pause/seek
  useEffect(() => {
    wakeLoopRef.current();
  }, [isPlaying, currentTime]);

  // MOUNT ONCE: High-FPS neon concert singer + dynamic pitch-driven mouth + vocal note stream
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;
    let backdropCanvas: HTMLCanvasElement | null = null;

    const buildBackdrop = (width: number, height: number, dpr: number) => {
      const off = document.createElement('canvas');
      off.width = Math.floor(width * dpr);
      off.height = Math.floor(height * dpr);
      const bctx = off.getContext('2d', { alpha: false });
      if (!bctx) return off;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep midnight concert stage backdrop
      const bgGrad = bctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#040919');
      bgGrad.addColorStop(0.52, '#0E0A2A');
      bgGrad.addColorStop(1, '#1A082A');
      bctx.fillStyle = bgGrad;
      bctx.fillRect(0, 0, width, height);

      // Twin diagonal concert spotlight cones (blue left, violet/magenta right)
      bctx.save();
      bctx.globalCompositeOperation = 'lighter';
      const spotL = bctx.createRadialGradient(width * 0.16, -height * 0.1, 20, width * 0.3, height * 0.45, width * 0.55);
      spotL.addColorStop(0, 'rgba(37, 99, 235, 0.28)');
      spotL.addColorStop(0.55, 'rgba(56, 189, 248, 0.09)');
      spotL.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = spotL;
      bctx.fillRect(0, 0, width, height);

      const spotR = bctx.createRadialGradient(width * 0.88, height * 0.06, 20, width * 0.72, height * 0.45, width * 0.52);
      spotR.addColorStop(0, 'rgba(217, 70, 239, 0.26)');
      spotR.addColorStop(0.55, 'rgba(139, 92, 246, 0.1)');
      spotR.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = spotR;
      bctx.fillRect(0, 0, width, height);

      // Ambient background cosmic bokeh stars
      for (const s of BG_STARS) {
        const sx = s.nx * width;
        const sy = s.ny * height;
        bctx.beginPath();
        bctx.arc(sx, sy, s.size, 0, Math.PI * 2);
        bctx.fillStyle = hexToRgba(s.color, 0.46);
        bctx.fill();
      }
      bctx.restore();
      return off;
    };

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
        backdropCanvas = buildBackdrop(width, height, dpr);
      }
      sizeRef.current = { width, height, dpr };
    };

    const getStageRect = (width: number, height: number) => {
      // Preserve crisp 16:9 composition matching the reference artwork
      const aspect = 1.76;
      let stageW = width;
      let stageH = stageW / aspect;
      if (stageH > height) {
        stageH = height;
        stageW = stageH * aspect;
      }
      const ox = (width - stageW) * 0.5;
      const oy = (height - stageH) * 0.5;
      return { ox, oy, stageW, stageH, unit: stageH };
    };

    const spawnVocalBurst = (
      ev: VoiceNoteEvent,
      mouthX: number,
      mouthY: number,
      unit: number
    ) => {
      // Spawn main glowing musical note emerging directly from the mouth
      const upBias = -0.38 - ev.pitchNorm * 0.56; // Higher notes soar higher upward-right!
      const speedX = unit * (0.46 + ev.velocity * 0.28 + Math.random() * 0.14);
      const speedY = unit * (upBias * 0.36 + (Math.random() - 0.5) * 0.12);

      if (notesRef.current.length < 52) {
        notesRef.current.push({
          x: mouthX + unit * 0.032,
          y: mouthY + (Math.random() - 0.5) * unit * 0.02,
          vx: speedX,
          vy: speedY,
          wobblePhase: Math.random() * Math.PI * 2,
          wobbleAmp: unit * (0.014 + Math.random() * 0.016),
          size: unit * (0.062 + ev.velocity * 0.036 + ev.pitchNorm * 0.026),
          rotation: (Math.random() - 0.5) * 0.28,
          vRot: (Math.random() - 0.5) * 0.55,
          glyph: ev.glyph,
          noteName: ev.noteName,
          color: ev.color,
          life: 0,
          maxLife: 1.75 + Math.random() * 0.65,
        });

        // On expressive mid-to-high vocal notes, emit a smaller sparkling companion glyph
        if (ev.pitchNorm > 0.35 && notesRef.current.length < 52) {
          const companionPalette = ['#38BDF8', '#EC4899', '#FBBF24', '#A855F7'];
          const compGlyphs: ('♪' | '♫' | '♩' | '𝄞')[] = ['♪', '♫', '𝄞', '♩'];
          notesRef.current.push({
            x: mouthX + unit * 0.045,
            y: mouthY + (Math.random() - 0.5) * unit * 0.035,
            vx: speedX * (0.72 + Math.random() * 0.35),
            vy: speedY * (1.15 + Math.random() * 0.25) - unit * 0.04,
            wobblePhase: Math.random() * Math.PI * 2,
            wobbleAmp: unit * 0.018,
            size: unit * (0.038 + ev.pitchNorm * 0.022),
            rotation: (Math.random() - 0.5) * 0.4,
            vRot: (Math.random() - 0.5) * 0.7,
            glyph: compGlyphs[Math.floor(Math.random() * compGlyphs.length)],
            noteName: '',
            color: companionPalette[Math.floor(Math.random() * companionPalette.length)],
            life: 0,
            maxLife: 1.35 + Math.random() * 0.5,
          });
        }
      }

      // Spawn companion cosmic 4-point stars & glowing breath sparkles
      const sparkPalette = [ev.color, '#38BDF8', '#EC4899', '#FDE68A', '#FFFFFF'];
      const count = 11 + Math.round(ev.velocity * 8);
      for (let i = 0; i < count; i++) {
        if (sparklesRef.current.length > 200) break;
        const angle = -0.78 + Math.random() * 1.18 - ev.pitchNorm * 0.22;
        const speed = unit * (0.28 + Math.random() * 0.64);
        sparklesRef.current.push({
          x: mouthX + unit * 0.025 + Math.random() * unit * 0.04,
          y: mouthY + (Math.random() - 0.5) * unit * 0.035,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2.4 + Math.random() * 6.0,
          isStar: i % 3 === 0,
          color: sparkPalette[i % sparkPalette.length],
          life: 0,
          maxLife: 0.85 + Math.random() * 1.0,
        });
      }
    };

    const drawFourPointStar = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = color === '#FFFFFF' ? `rgba(255,255,255,${alpha})` : hexToRgba(color, alpha);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : r * 0.24;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawVocalWaveRibbons = (
      mouthX: number,
      mouthY: number,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      nowMs: number,
      mouthOpen: number,
      energy: number,
      pitchNorm: number,
      primaryColor: string
    ) => {
      const intensity = Math.max(0.1, energy * 0.92 + mouthOpen * 0.35);
      const startX = mouthX + stage.unit * 0.034; // Start just past lips so mouth cavity & teeth stay crisp!
      const streamLen = stage.stageW * (0.37 + intensity * 0.14);
      const timeSec = nowMs * 0.0042;
      const ribbons = [
        { color: '#38BDF8', phase: 0.0, ySpread: -0.02, width: 18 },
        { color: '#EC4899', phase: 1.4, ySpread: -0.09, width: 22 },
        { color: primaryColor, phase: 2.9, ySpread: -0.15, width: 16 },
        { color: '#F59E0B', phase: 4.3, ySpread: -0.05, width: 10 },
        { color: '#A855F7', phase: 5.4, ySpread: -0.2, width: 13 },
      ];

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const rib of ribbons) {
        const steps = 30;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = startX + t * streamLen;
          // Graceful S-curve vocal ribbon arcing upward-right over the microphone
          const liftCurve = -Math.pow(t, 1.28) * stage.stageH * (0.28 + pitchNorm * 0.16);
          const waveAmp = stage.unit * (0.015 + intensity * 0.044) * Math.sin(t * Math.PI);
          const waveY = Math.sin(t * 7.2 - timeSec * 1.8 + rib.phase) * waveAmp;
          const fanY = Math.pow(t, 1.15) * rib.ySpread * stage.stageH * (0.4 + mouthOpen * 0.9);
          const y = mouthY + liftCurve + waveY + fanY;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const grad = ctx.createLinearGradient(startX, mouthY, startX + streamLen, mouthY - stage.stageH * 0.32);
        grad.addColorStop(0, hexToRgba(rib.color, Math.min(0.65, 0.12 + intensity * 0.45)));
        grad.addColorStop(0.28, hexToRgba(rib.color, Math.min(0.82, 0.2 + intensity * 0.62)));
        grad.addColorStop(0.7, hexToRgba(rib.color, Math.min(0.55, 0.12 + intensity * 0.42)));
        grad.addColorStop(1, hexToRgba(rib.color, 0));

        // Broad translucent glowing silk band
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(2.5, rib.width * (0.28 + mouthOpen * 0.95));
        ctx.stroke();

        // Crisp luminous inner filament core
        ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.55, intensity * 0.42)})`;
        ctx.lineWidth = Math.max(1, rib.width * 0.15 * (0.35 + mouthOpen * 0.75));
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawSingerProfile = (
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      mouthOpen: number,
      energy: number,
      primaryColor: string
    ) => {
      const pt = (nx: number, ny: number) => ({
        x: stage.ox + nx * stage.stageW,
        y: stage.oy + ny * stage.stageH,
      });

      // Dramatic, natural jaw hinge articulation:
      // mouthOpen = 0    -> lips completely sealed together
      // mouthOpen = 0.14 -> narrow focused opening for deep/low notes
      // mouthOpen = 1.0  -> wide passionate singing mouth showing upper teeth & dark vocal cavity!
      const jawDrop = mouthOpen * 0.168;
      const jawBack = mouthOpen * 0.018;
      const headPivot = pt(0.27, 0.54);

      ctx.save();
      ctx.translate(headPivot.x, headPivot.y);
      ctx.rotate(-mouthOpen * 0.05);
      ctx.translate(-headPivot.x, -headPivot.y);

      // Sculpted heroic male vocalist profile coordinates facing right
      const foreheadTop = pt(0.398, 0.132);
      const forehead = pt(0.424, 0.205);
      const brow = pt(0.44, 0.254);
      const noseBridge = pt(0.436, 0.276);
      const noseTip = pt(0.486, 0.342);
      const noseBase = pt(0.456, 0.38);

      // Upper lip raises subtly on high soaring notes
      const upperLipTop = pt(0.468, 0.404 - mouthOpen * 0.01);
      const upperLipInner = pt(0.452, 0.418 - mouthOpen * 0.012);

      // Deep interior corner of the singing mouth cavity
      const mouthCorner = pt(0.396 - mouthOpen * 0.012, 0.434 + jawDrop * 0.34);

      // Lower jaw & chin articulate cleanly downward around the jaw joint
      const lowerLipInner = pt(0.448 - jawBack, 0.422 + jawDrop * 0.94);
      const lowerLipTip = pt(0.464 - jawBack, 0.436 + jawDrop * 0.96);
      const chinIndent = pt(0.448 - jawBack, 0.464 + jawDrop * 0.98);
      const chinTip = pt(0.462 - jawBack * 0.9, 0.528 + jawDrop * 1.02);
      const underChin = pt(0.395 - jawBack * 0.5, 0.576 + jawDrop * 0.72);
      const throat = pt(0.376, 0.675);
      const frontCollar = pt(0.352, 0.875);
      const bottomFront = pt(0.375, 1.03);
      const bottomBack = pt(0.01, 1.03);
      const backShoulder = pt(0.118, 0.77);
      const backNeck = pt(0.184, 0.625);
      const nape = pt(0.168, 0.525);

      // 1. Sculpted Dark Vocal Cavity & Bright White Upper Teeth (visible ONLY as mouth opens!)
      if (mouthOpen > 0.03) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mouthCorner.x, mouthCorner.y);
        ctx.quadraticCurveTo(
          (mouthCorner.x + upperLipInner.x) * 0.52,
          upperLipInner.y - stage.unit * (0.008 + mouthOpen * 0.012),
          upperLipTop.x,
          upperLipTop.y
        );
        ctx.lineTo(lowerLipTip.x, lowerLipTip.y);
        ctx.quadraticCurveTo(
          (mouthCorner.x + lowerLipInner.x) * 0.48,
          lowerLipInner.y + stage.unit * (0.014 + mouthOpen * 0.018),
          mouthCorner.x,
          mouthCorner.y
        );
        ctx.closePath();

        // Deep dramatic indigo-black vocal cavity with subtle neon resonance at the lip edge
        const cavGrad = ctx.createLinearGradient(mouthCorner.x, mouthCorner.y, upperLipTop.x, mouthCorner.y);
        cavGrad.addColorStop(0, '#04020B');
        cavGrad.addColorStop(0.58, '#130829');
        cavGrad.addColorStop(1, hexToRgba(primaryColor, 0.25 + energy * 0.35));
        ctx.fillStyle = cavGrad;
        ctx.fill();
        ctx.clip();

        // Crisp white upper teeth row gleaming beneath the upper lip (signature detail from reference!)
        if (mouthOpen > 0.2) {
          const teethAlpha = Math.min(0.98, (mouthOpen - 0.18) * 1.55);
          const teethH = stage.unit * (0.014 + mouthOpen * 0.022);
          ctx.beginPath();
          ctx.moveTo(mouthCorner.x + stage.unit * 0.018, upperLipInner.y + stage.unit * 0.003);
          ctx.quadraticCurveTo(
            upperLipInner.x - stage.unit * 0.006,
            upperLipInner.y - stage.unit * 0.004,
            upperLipTop.x - stage.unit * 0.003,
            upperLipInner.y + stage.unit * 0.002
          );
          ctx.lineTo(upperLipTop.x - stage.unit * 0.008, upperLipInner.y + teethH);
          ctx.quadraticCurveTo(
            (mouthCorner.x + upperLipInner.x) * 0.56,
            upperLipInner.y + teethH + stage.unit * 0.006,
            mouthCorner.x + stage.unit * 0.022,
            upperLipInner.y + stage.unit * 0.008
          );
          ctx.closePath();
          ctx.fillStyle = `rgba(248, 250, 255, ${teethAlpha})`;
          ctx.fill();
        }

        // Subtle curved inner tongue/lower palate rim on wide high notes
        if (mouthOpen > 0.45) {
          ctx.beginPath();
          ctx.moveTo(mouthCorner.x + stage.unit * 0.01, mouthCorner.y + stage.unit * 0.025);
          ctx.quadraticCurveTo(
            (mouthCorner.x + lowerLipInner.x) * 0.55,
            lowerLipInner.y - stage.unit * 0.026,
            lowerLipInner.x - stage.unit * 0.008,
            lowerLipInner.y - stage.unit * 0.002
          );
          ctx.strokeStyle = `rgba(217, 70, 239, ${(mouthOpen - 0.4) * 0.65})`;
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Heroic Male Singer Silhouette Path with Tousled Layered Hair & Dynamic Jaw
      ctx.beginPath();
      ctx.moveTo(bottomBack.x, bottomBack.y);
      ctx.quadraticCurveTo(stage.ox + 0.055 * stage.stageW, stage.oy + 0.86 * stage.stageH, backShoulder.x, backShoulder.y);
      ctx.quadraticCurveTo(stage.ox + 0.15 * stage.stageW, stage.oy + 0.72 * stage.stageH, backNeck.x, backNeck.y);
      ctx.quadraticCurveTo(stage.ox + 0.188 * stage.stageW, stage.oy + 0.58 * stage.stageH, nape.x, nape.y);

      // Dynamic swept-back rock-vocalist hair tufts along back & crown (matching reference!)
      ctx.quadraticCurveTo(stage.ox + 0.132 * stage.stageW, stage.oy + 0.45 * stage.stageH, stage.ox + 0.108 * stage.stageW, stage.oy + 0.34 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.095 * stage.stageW, stage.oy + 0.28 * stage.stageH, stage.ox + 0.088 * stage.stageW, stage.oy + 0.255 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.112 * stage.stageW, stage.oy + 0.235 * stage.stageH, stage.ox + 0.094 * stage.stageW, stage.oy + 0.195 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.125 * stage.stageW, stage.oy + 0.175 * stage.stageH, stage.ox + 0.118 * stage.stageW, stage.oy + 0.135 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.155 * stage.stageW, stage.oy + 0.105 * stage.stageH, stage.ox + 0.172 * stage.stageW, stage.oy + 0.068 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.235 * stage.stageW, stage.oy + 0.025 * stage.stageH, stage.ox + 0.302 * stage.stageW, stage.oy + 0.012 * stage.stageH);
      // Swept-up front hair crest spikes
      ctx.quadraticCurveTo(stage.ox + 0.352 * stage.stageW, stage.oy + 0.01 * stage.stageH, stage.ox + 0.398 * stage.stageW, stage.oy + 0.008 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.422 * stage.stageW, stage.oy + 0.042 * stage.stageH, stage.ox + 0.398 * stage.stageW, stage.oy + 0.088 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.415 * stage.stageW, stage.oy + 0.105 * stage.stageH, foreheadTop.x, foreheadTop.y);

      // Sculpted masculine forehead, brow ridge, nose bridge & slightly upturned nose tip
      ctx.quadraticCurveTo(stage.ox + 0.418 * stage.stageW, stage.oy + 0.168 * stage.stageH, forehead.x, forehead.y);
      ctx.quadraticCurveTo(stage.ox + 0.44 * stage.stageW, stage.oy + 0.228 * stage.stageH, brow.x, brow.y);
      ctx.quadraticCurveTo(stage.ox + 0.435 * stage.stageW, stage.oy + 0.266 * stage.stageH, noseBridge.x, noseBridge.y);
      ctx.quadraticCurveTo(stage.ox + 0.474 * stage.stageW, stage.oy + 0.312 * stage.stageH, noseTip.x, noseTip.y);
      ctx.quadraticCurveTo(stage.ox + 0.492 * stage.stageW, stage.oy + 0.362 * stage.stageH, noseBase.x, noseBase.y);

      // Philtrum & upper lip
      ctx.quadraticCurveTo(stage.ox + 0.464 * stage.stageW, stage.oy + 0.392 * stage.stageH, upperLipTop.x, upperLipTop.y);
      ctx.lineTo(upperLipInner.x, upperLipInner.y);

      // Articulated Mouth Interior Contour:
      // Tightly sealed line when closed/silent; wide expressive open curve on high notes!
      if (mouthOpen > 0.03) {
        ctx.quadraticCurveTo(
          (mouthCorner.x + upperLipInner.x) * 0.5,
          upperLipInner.y + stage.unit * 0.004,
          mouthCorner.x,
          mouthCorner.y
        );
        ctx.quadraticCurveTo(
          (mouthCorner.x + lowerLipInner.x) * 0.48,
          lowerLipInner.y + stage.unit * 0.012,
          lowerLipInner.x,
          lowerLipInner.y
        );
      } else {
        // Completely closed mouth crease
        const closedMidY = (upperLipInner.y + lowerLipInner.y) * 0.5;
        ctx.lineTo(mouthCorner.x + stage.unit * 0.024, closedMidY);
        ctx.lineTo(lowerLipInner.x, lowerLipInner.y);
      }

      // Lower lip, chin cleft, sculpted masculine chin & jawline
      ctx.lineTo(lowerLipTip.x, lowerLipTip.y);
      ctx.quadraticCurveTo(chinIndent.x, chinIndent.y, chinTip.x, chinTip.y);
      ctx.quadraticCurveTo(stage.ox + 0.455 * stage.stageW, underChin.y + stage.unit * 0.012, underChin.x, underChin.y);

      // Throat, Adam's apple hint & front chest/collar
      ctx.quadraticCurveTo(stage.ox + 0.382 * stage.stageW, stage.oy + 0.625 * stage.stageH, throat.x, throat.y);
      ctx.quadraticCurveTo(stage.ox + 0.364 * stage.stageW, stage.oy + 0.77 * stage.stageH, frontCollar.x, frontCollar.y);
      ctx.lineTo(bottomFront.x, bottomFront.y);
      ctx.closePath();

      // Deep velvety midnight silhouette fill
      const bodyGrad = ctx.createLinearGradient(
        stage.ox + 0.1 * stage.stageW,
        stage.oy + 0.08 * stage.stageH,
        stage.ox + 0.49 * stage.stageW,
        stage.oy + 0.76 * stage.stageH
      );
      bodyGrad.addColorStop(0, '#070412');
      bodyGrad.addColorStop(0.7, '#0A0618');
      bodyGrad.addColorStop(1, '#140929');
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Luminous concert rim-light contour (magenta-violet back -> warm amber-gold & neon face rim!)
      const rimGrad = ctx.createLinearGradient(
        stage.ox + 0.1 * stage.stageW,
        stage.oy + 0.22 * stage.stageH,
        stage.ox + 0.49 * stage.stageW,
        stage.oy + 0.42 * stage.stageH
      );
      rimGrad.addColorStop(0, '#C026D3');
      rimGrad.addColorStop(0.52, '#EC4899');
      rimGrad.addColorStop(0.84, energy > 0.25 ? primaryColor : '#F59E0B');
      rimGrad.addColorStop(1, '#FEF08A');

      ctx.lineWidth = Math.max(2.5, stage.unit * 0.0058);
      ctx.strokeStyle = rimGrad;
      ctx.stroke();

      // 3. Expressive Facial Contour Details (Closed Singing Eye, Brow Furrow, Anatomical Ear, Cheek Fold & Collar)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Closed passionate singing eye with double crease
      const eyeStart = pt(0.376, 0.282);
      const eyeEnd = pt(0.418, 0.274);
      ctx.beginPath();
      ctx.moveTo(eyeStart.x, eyeStart.y);
      ctx.quadraticCurveTo(
        (eyeStart.x + eyeEnd.x) * 0.5,
        eyeStart.y + stage.unit * (0.013 + mouthOpen * 0.007),
        eyeEnd.x,
        eyeEnd.y
      );
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Furrowed singing eyebrow highlight
      const browA = pt(0.378, 0.254 - mouthOpen * 0.009);
      const browB = pt(0.426, 0.246 - mouthOpen * 0.006);
      ctx.beginPath();
      ctx.moveTo(browA.x, browA.y);
      ctx.quadraticCurveTo(stage.ox + 0.406 * stage.stageW, browA.y - stage.unit * 0.012, browB.x, browB.y);
      ctx.strokeStyle = '#F472B6';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Nostril & cheek singing strain contour
      ctx.beginPath();
      ctx.arc(stage.ox + 0.456 * stage.stageW, stage.oy + 0.362 * stage.stageH, stage.unit * 0.008, 0.4, 2.7);
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const cheekTop = pt(0.416, 0.365);
      const cheekBot = pt(0.39, 0.436 + jawDrop * 0.3);
      ctx.beginPath();
      ctx.moveTo(cheekTop.x, cheekTop.y);
      ctx.quadraticCurveTo(stage.ox + 0.402 * stage.stageW, stage.oy + 0.402 * stage.stageH, cheekBot.x, cheekBot.y);
      ctx.strokeStyle = hexToRgba('#A855F7', 0.45 + mouthOpen * 0.4);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Anatomical profile ear with outer rim & inner helix curve
      const earX = stage.ox + 0.264 * stage.stageW;
      const earY = stage.oy + 0.402 * stage.stageH;
      const earS = stage.unit;
      ctx.beginPath();
      ctx.moveTo(earX + earS * 0.015, earY - earS * 0.055);
      ctx.bezierCurveTo(
        earX - earS * 0.048,
        earY - earS * 0.085,
        earX - earS * 0.068,
        earY + earS * 0.01,
        earX - earS * 0.018,
        earY + earS * 0.065
      );
      ctx.quadraticCurveTo(earX + earS * 0.018, earY + earS * 0.082, earX + earS * 0.032, earY + earS * 0.042);
      ctx.strokeStyle = '#9333EA';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(earX + earS * 0.004, earY - earS * 0.032);
      ctx.bezierCurveTo(
        earX - earS * 0.032,
        earY - earS * 0.042,
        earX - earS * 0.036,
        earY + earS * 0.018,
        earX - earS * 0.005,
        earY + earS * 0.036
      );
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Stylized T-shirt collar & front neck sternocleidomastoid accent
      ctx.beginPath();
      ctx.moveTo(stage.ox + 0.132 * stage.stageW, stage.oy + 0.785 * stage.stageH);
      ctx.quadraticCurveTo(stage.ox + 0.245 * stage.stageW, stage.oy + 0.845 * stage.stageH, stage.ox + 0.348 * stage.stageW, stage.oy + 0.96 * stage.stageH);
      ctx.strokeStyle = 'rgba(217, 70, 239, 0.78)';
      ctx.lineWidth = 2.1;
      ctx.stroke();

      ctx.restore();

      // Return exact world coordinates of the mouth opening center for note emission!
      return {
        mouthX: stage.ox + 0.464 * stage.stageW,
        mouthY: stage.oy + (0.418 + jawDrop * 0.42) * stage.stageH,
      };
    };

    const drawMicrophoneAndHand = (
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      energy: number,
      primaryColor: string,
      nowMs: number
    ) => {
      const vib = energy * Math.sin(nowMs * 0.045) * 2.0;
      const micPivotX = stage.ox + 0.612 * stage.stageW;
      const micPivotY = stage.oy + 0.575 * stage.stageH + vib;
      const unit = stage.unit;

      ctx.save();
      ctx.translate(micPivotX, micPivotY);
      ctx.rotate(0.41); // Angled gracefully toward singer's mouth (matching reference image!)

      // 1. Cable curving off lower-right with neon specular rim
      ctx.beginPath();
      ctx.moveTo(unit * 0.51, 0);
      ctx.bezierCurveTo(unit * 0.65, unit * 0.08, unit * 0.68, unit * 0.32, unit * 0.59, unit * 0.6);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#F472B6';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // 2. Iridescent Neon Microphone Handle Barrel + Tail Connector
      const handleLen = unit * 0.49;
      const handleHStart = unit * 0.112;
      const handleHEnd = unit * 0.074;

      const barrelGrad = ctx.createLinearGradient(unit * 0.04, -handleHStart * 0.6, handleLen, handleHEnd * 0.6);
      barrelGrad.addColorStop(0, '#38BDF8');
      barrelGrad.addColorStop(0.26, '#EC4899');
      barrelGrad.addColorStop(0.55, '#8B5CF6');
      barrelGrad.addColorStop(0.8, '#F59E0B');
      barrelGrad.addColorStop(1, '#22D3EE');

      ctx.beginPath();
      ctx.moveTo(unit * 0.045, -handleHStart * 0.5);
      ctx.lineTo(handleLen, -handleHEnd * 0.5);
      ctx.lineTo(handleLen + unit * 0.032, -handleHEnd * 0.34);
      ctx.lineTo(handleLen + unit * 0.032, handleHEnd * 0.34);
      ctx.lineTo(handleLen, handleHEnd * 0.5);
      ctx.lineTo(unit * 0.045, handleHStart * 0.5);
      ctx.closePath();
      ctx.fillStyle = barrelGrad;
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = '#F8FAFC';
      ctx.stroke();

      // Chrome collar rings near mic capsule neck
      ctx.beginPath();
      ctx.moveTo(unit * 0.082, -handleHStart * 0.48);
      ctx.lineTo(unit * 0.082, handleHStart * 0.48);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Specular metallic highlight streak along upper barrel
      ctx.beginPath();
      ctx.moveTo(unit * 0.095, -handleHStart * 0.28);
      ctx.lineTo(handleLen - unit * 0.03, -handleHEnd * 0.24);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // 3. Spherical Wire-Mesh Microphone Grille (pointing left toward mouth)
      const grilleR = unit * 0.096;
      const grilleX = -unit * 0.016;

      // Active reactive halo around mic capsule when voice hits!
      if (energy > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const micGlow = ctx.createRadialGradient(grilleX, 0, grilleR * 0.25, grilleX, 0, grilleR * 1.95);
        micGlow.addColorStop(0, hexToRgba(primaryColor, energy * 0.55));
        micGlow.addColorStop(0.5, hexToRgba('#38BDF8', energy * 0.22));
        micGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = micGlow;
        ctx.beginPath();
        ctx.arc(grilleX, 0, grilleR * 1.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(grilleX, 0, grilleR, 0, Math.PI * 2);
      const grilleGrad = ctx.createRadialGradient(
        grilleX - grilleR * 0.35,
        -grilleR * 0.38,
        grilleR * 0.08,
        grilleX,
        0,
        grilleR
      );
      grilleGrad.addColorStop(0, '#67E8F9');
      grilleGrad.addColorStop(0.32, '#2563EB');
      grilleGrad.addColorStop(0.7, '#3B0764');
      grilleGrad.addColorStop(1, '#1E1038');
      ctx.fillStyle = grilleGrad;
      ctx.fill();
      ctx.clip();

      // Curved spherical cross-hatched wire mesh lines
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.52)';
      ctx.lineWidth = 1.25;
      for (let g = -grilleR; g <= grilleR; g += grilleR * 0.2) {
        ctx.beginPath();
        ctx.moveTo(grilleX + g, -grilleR);
        ctx.quadraticCurveTo(grilleX + g * 1.25, 0, grilleX + g, grilleR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(grilleX - grilleR, g);
        ctx.quadraticCurveTo(grilleX, g * 1.18, grilleX + grilleR, g);
        ctx.stroke();
      }
      ctx.restore();

      // Sleek thin chrome equatorial ring (replaces the old bulky white oval!)
      ctx.beginPath();
      ctx.ellipse(grilleX + unit * 0.015, 0, unit * 0.014, grilleR * 0.99, 0, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = '#EC4899';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Outer grille rim highlight
      ctx.beginPath();
      ctx.arc(grilleX, 0, grilleR, 0, Math.PI * 2);
      ctx.strokeStyle = '#67E8F9';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // 4. Cohesive Anatomical Silhouette Hand Gripping the Microphone Barrel
      // Draw curled fingers FIRST in mic-aligned space so they wrap directly over the angled barrel!
      const fingerStartX = unit * 0.145;
      const fingerSpacing = unit * 0.056;
      for (let f = 0; f < 4; f++) {
        const fx = fingerStartX + f * fingerSpacing;
        const fingerW = unit * (0.054 - f * 0.002);
        const fingerTop = -handleHStart * 0.62 - (f === 1 ? unit * 0.012 : 0);
        const fingerBot = handleHStart * 0.42;

        ctx.beginPath();
        ctx.roundRect(fx - fingerW * 0.5, fingerTop, fingerW, fingerBot - fingerTop, fingerW * 0.45);
        ctx.fillStyle = '#070411';
        ctx.fill();
        ctx.lineWidth = 2.1;
        ctx.strokeStyle = f < 2 ? '#F472B6' : '#C084FC';
        ctx.stroke();

        // Subtle knuckle highlight arc on top of each curled finger
        ctx.beginPath();
        ctx.arc(fx, fingerTop + fingerW * 0.48, fingerW * 0.34, Math.PI * 1.15, Math.PI * 1.85);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Now draw the seamless palm, lower thumb wrap & vertical wrist/forearm silhouette!
      ctx.save();
      ctx.rotate(-0.41); // Orient wrist & forearm vertically toward bottom edge

      const palmX = unit * 0.22;
      const palmY = unit * 0.15;

      // Cohesive palm + wrist + forearm silhouette
      ctx.beginPath();
      ctx.moveTo(palmX - unit * 0.072, unit * 0.56);
      ctx.quadraticCurveTo(palmX - unit * 0.058, palmY + unit * 0.16, palmX - unit * 0.105, palmY + unit * 0.045);
      // Natural curved thumb pressing cleanly against underside of mic barrel
      ctx.quadraticCurveTo(palmX - unit * 0.145, palmY - unit * 0.015, palmX - unit * 0.092, palmY - unit * 0.058);
      ctx.quadraticCurveTo(palmX - unit * 0.042, palmY - unit * 0.075, palmX - unit * 0.005, palmY - unit * 0.025);
      // Blend smoothly across lower palm beneath the 4 gripping fingers
      ctx.quadraticCurveTo(palmX + unit * 0.095, palmY - unit * 0.01, palmX + unit * 0.135, palmY + unit * 0.045);
      ctx.quadraticCurveTo(palmX + unit * 0.148, palmY + unit * 0.125, palmX + unit * 0.072, palmY + unit * 0.21);
      ctx.lineTo(palmX + unit * 0.058, unit * 0.56);
      ctx.closePath();
      ctx.fillStyle = '#070411';
      ctx.fill();

      const handRim = ctx.createLinearGradient(palmX - unit * 0.14, palmY - unit * 0.06, palmX + unit * 0.14, palmY + unit * 0.3);
      handRim.addColorStop(0, '#38BDF8');
      handRim.addColorStop(0.45, '#EC4899');
      handRim.addColorStop(1, '#A855F7');
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = handRim;
      ctx.stroke();

      // Subtle thumb crease accent line inside palm
      ctx.beginPath();
      ctx.moveTo(palmX - unit * 0.088, palmY - unit * 0.01);
      ctx.quadraticCurveTo(palmX - unit * 0.032, palmY + unit * 0.022, palmX - unit * 0.012, palmY + unit * 0.078);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.restore();
      ctx.restore();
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
        voiceData: data,
        currentTime: propTime,
        isPlaying: playing,
        getLiveSongTime: readLiveTime,
      } = stateRef.current;

      const liveTime = playing ? readLiveTime() : propTime;
      const jumped =
        liveTime < prevSongTimeRef.current - 0.05 ||
        liveTime > prevSongTimeRef.current + 0.5;
      if (jumped) {
        triggeredUidsRef.current.clear();
        notesRef.current = [];
        sparklesRef.current = [];
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const stage = getStageRect(width, height);

      // Evaluate live active vocal/wind notes & target mouth aperture
      const snap = evaluateVoiceAtTime(data.events, data.minMidi, data.maxMidi, liveTime);

      // Smooth spring-damped mouth articulation + subtle vocal vibrato on sustained notes
      const attackSpeed = snap.targetMouthOpen > smoothMouthRef.current ? 16 : 9;
      const mouthLerp = 1 - Math.exp(-dt * attackSpeed);
      smoothMouthRef.current += (snap.targetMouthOpen - smoothMouthRef.current) * mouthLerp;
      const vibrato =
        snap.activeNotes.length > 0 && playing
          ? Math.sin(nowMs * 0.032) * 0.025 * smoothMouthRef.current
          : 0;
      const effectiveMouthOpen = Math.max(0, Math.min(1, smoothMouthRef.current + vibrato));

      smoothEnergyRef.current += (snap.energy - smoothEnergyRef.current) * (1 - Math.exp(-dt * 11));
      if (snap.activeNotes.length > 0) {
        smoothPitchRef.current += (snap.pitchNorm - smoothPitchRef.current) * (1 - Math.exp(-dt * 8));
      }

      // 1. DEEP MIDNIGHT CONCERT STAGE BACKDROP + VOLUMETRIC SPOTLIGHTS (cached offscreen!)
      if (backdropCanvas) {
        ctx.drawImage(backdropCanvas, 0, 0, width, height);
      } else {
        ctx.fillStyle = '#07081C';
        ctx.fillRect(0, 0, width, height);
      }

      // 2. DRAW SINGER PROFILE SILHOUETTE + DYNAMIC ARTICULATED MOUTH
      const { mouthX, mouthY } = drawSingerProfile(
        stage,
        effectiveMouthOpen,
        smoothEnergyRef.current,
        snap.primaryColor
      );

      // Spawn glowing musical notes directly from the mouth whenever a new MIDI note begins!
      const events = data.events;
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.time > liveTime + 0.02) break;
        if (ev.time >= liveTime - 0.12 && !triggeredUidsRef.current.has(ev.uid)) {
          triggeredUidsRef.current.add(ev.uid);
          spawnVocalBurst(ev, mouthX, mouthY, stage.unit);
        }
      }

      // 3. LUMINOUS VOCAL SOUND-WAVE RIBBONS EMERGING FROM THE MOUTH
      if (effectiveMouthOpen > 0.02 || smoothEnergyRef.current > 0.02) {
        // Subtle radiant vocal aura just outside the lips (never washing out the mouth cavity or teeth!)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const auraX = mouthX + stage.unit * 0.048;
        const breathR = stage.unit * (0.065 + effectiveMouthOpen * 0.085);
        const bg = ctx.createRadialGradient(auraX, mouthY, 2, auraX, mouthY, breathR);
        bg.addColorStop(0, hexToRgba(snap.primaryColor, 0.24 + smoothEnergyRef.current * 0.3));
        bg.addColorStop(0.55, hexToRgba('#EC4899', 0.12 + smoothEnergyRef.current * 0.16));
        bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(auraX, mouthY, breathR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawVocalWaveRibbons(
          mouthX,
          mouthY,
          stage,
          playing ? nowMs : liveTime * 1000,
          effectiveMouthOpen,
          smoothEnergyRef.current,
          smoothPitchRef.current,
          snap.primaryColor
        );
      }

      // 4. UPDATE & DRAW FLOATING MUSICAL NOTES + COSMIC SPARKLES
      const simDt = playing ? dt : 0;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = sparklesRef.current.length - 1; i >= 0; i--) {
        const sp = sparklesRef.current[i];
        if (simDt > 0) {
          sp.life += simDt;
          if (sp.life >= sp.maxLife) {
            sparklesRef.current.splice(i, 1);
            continue;
          }
          sp.x += sp.vx * simDt;
          sp.y += sp.vy * simDt;
          sp.vx *= Math.pow(0.62, simDt);
          sp.vy *= Math.pow(0.68, simDt);
        }

        const alpha = Math.sin((sp.life / sp.maxLife) * Math.PI);
        if (sp.isStar) {
          drawFourPointStar(sp.x, sp.y, sp.size * (0.7 + alpha * 0.7), sp.color, alpha * 0.95);
        } else {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size * 0.65, 0, Math.PI * 2);
          ctx.fillStyle =
            sp.color === '#FFFFFF'
              ? `rgba(255,255,255,${alpha * 0.9})`
              : hexToRgba(sp.color, alpha * 0.85);
          ctx.fill();
        }
      }

      for (let i = notesRef.current.length - 1; i >= 0; i--) {
        const nt = notesRef.current[i];
        if (simDt > 0) {
          nt.life += simDt;
          if (nt.life >= nt.maxLife) {
            notesRef.current.splice(i, 1);
            continue;
          }
          nt.x += nt.vx * simDt;
          nt.y += nt.vy * simDt + Math.sin(nt.life * 6.5 + nt.wobblePhase) * nt.wobbleAmp * simDt * 5;
          nt.vx *= Math.pow(0.76, simDt);
          nt.rotation += nt.vRot * simDt;
        }

        const progress = nt.life / nt.maxLife;
        const fadeIn = Math.min(1, progress / 0.12);
        const fadeOut = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
        const alpha = fadeIn * fadeOut;
        const scalePop = 0.55 + fadeIn * 0.52 + progress * 0.18;

        ctx.save();
        ctx.translate(nt.x, nt.y);
        ctx.rotate(nt.rotation);
        ctx.scale(scalePop, scalePop);

        // Soft glowing neon aura around each musical note
        const haloR = nt.size * 0.95;
        const ng = ctx.createRadialGradient(0, 0, 2, 0, 0, haloR);
        ng.addColorStop(0, hexToRgba(nt.color, alpha * 0.72));
        ng.addColorStop(1, hexToRgba(nt.color, 0));
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp neon musical glyph (♪, ♫, ♩, 𝄞)
        ctx.font = `700 ${Math.round(nt.size)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = hexToRgba(nt.color, alpha * 0.96);
        ctx.strokeText(nt.glyph, 0, 0);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.96})`;
        ctx.fillText(nt.glyph, 0, 0);

        // Crisp subtle pitch label beneath main sung notes
        if (nt.noteName) {
          ctx.font = `700 ${Math.max(10, Math.round(nt.size * 0.27))}px "JetBrains Mono", monospace`;
          ctx.fillStyle = hexToRgba(nt.color, alpha * 0.95);
          ctx.fillText(nt.noteName, 0, nt.size * 0.58);
        }

        ctx.restore();
      }
      ctx.restore();

      // 5. DRAW HAND & GLOWING NEON STAGE MICROPHONE IN FOREGROUND
      drawMicrophoneAndHand(stage, smoothEnergyRef.current, snap.primaryColor, playing ? nowMs : liveTime * 1000);

      const mouthSettling = Math.abs(snap.targetMouthOpen - smoothMouthRef.current) > 0.008;
      const energySettling = Math.abs(snap.energy - smoothEnergyRef.current) > 0.008;

      if (playing || mouthSettling || energySettling) {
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

  const selectedTrack = song?.tracks.find((t) => t.id === selectedTrackId) ?? null;

  return (
    <section
      aria-label="Apresentação visual automática Voz com notas saindo da boca"
      data-testid="voice-section"
      data-selected-track={selectedTrack?.id ?? ''}
      className={
        embedded
          ? 'flex-1 min-h-0 h-full w-full flex flex-col bg-[#040814] relative overflow-hidden'
          : 'flex-1 min-h-0 flex flex-col bg-[#040814] border-t border-[#242934] relative overflow-hidden'
      }
    >
      {/* Top Stage Header Bar: Single-Channel Selector (prefers Wind instruments) */}
      {!embedded && (
        <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#0B0D14] flex flex-wrap items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
              Voz · Notas Vocais
            </span>
            <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
              Mais grave = boca mais fechada · 1 instrumento ativo
            </span>
          </div>

          {/* Dedicated Single-Channel Selector (defaults to Wind / Sopro instrument) */}
          {song && song.tracks.length > 0 && (
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="voice-channel-select"
                className="text-xs text-[#8E98AB] whitespace-nowrap shrink-0"
              >
                Instrumento na Voz
              </label>
              {selectedTrack && (
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: selectedTrack.color }}
                  aria-hidden="true"
                />
              )}
              <select
                id="voice-channel-select"
                aria-label="Selecionar instrumento único exibido no modelo Voz"
                value={selectedTrackId ?? ''}
                onChange={(e) => onSelectTrack(e.target.value)}
                className="max-w-[290px] px-2.5 py-1 text-xs font-semibold text-[#F3F5F8] bg-[#161B24] hover:bg-[#1C222E] border border-[#283040] hover:border-[#39445A] rounded-md transition-colors cursor-pointer truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {song.tracks.map((track) => (
                  <option
                    key={track.id}
                    value={track.id}
                    className="bg-[#11141A] text-[#F3F5F8]"
                  >
                    CH{String(track.channel + 1).padStart(2, '0')} · {track.instrumentName}
                    {track.customName ? ` (${track.customName})` : ''} · {track.noteCount} notas
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Uninterrupted Concert Vocal Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <canvas
          ref={canvasRef}
          data-testid="voice-canvas"
          className="block w-full h-full"
        />

        {!song && !embedded && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#0B0D18]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Visualização Voz com notas musicais ao vivo
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou a música de exemplo e pressione Play para ver as notas musicais e ondas luminosas saindo pela boca conforme a altura de cada nota.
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
