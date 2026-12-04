import { useEffect, useMemo, useRef } from 'react';
import { Guitar, Music2 } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  buildStringNoteEvents,
  evaluateStringInstrumentAtTime,
  fretToNeckPosition,
  getStringInstrumentSpec,
  solveTwoBoneIK,
  type Point2D,
  type StringInstrumentVariant,
  type StringNoteEvent,
} from '../utils/stringInstrumentLogic';

interface StringInstrumentVisualizerProps {
  variant: StringInstrumentVariant;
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
  fretLabel: string;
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function StringInstrumentVisualizer({
  variant,
  song,
  selectedTrackId,
  onSelectTrack,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
  embedded = false,
}: StringInstrumentVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const spec = useMemo(() => getStringInstrumentSpec(variant), [variant]);

  const events = useMemo<StringNoteEvent[]>(() => {
    if (!song) return [];
    return buildStringNoteEvents(song.tracks, selectedTrackId, transpose, variant);
  }, [song, selectedTrackId, transpose, variant]);

  // Persistent animation refs (never destroyed on React re-renders)
  const headNotesRef = useRef<HeadNoteParticle[]>([]);
  const sparksRef = useRef<StageSpark[]>([]);
  const triggeredUidsRef = useRef<Set<string>>(new Set());
  const smoothNeckPosRef = useRef<number>(0.26);
  const smoothFretStringRef = useRef<number>(1.5);
  const smoothPickStringRef = useRef<number>(1.5);
  const smoothPickSwingRef = useRef<number>(0);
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
    variant,
    spec,
    events,
    currentTime,
    isPlaying,
    getLiveSongTime,
  });

  stateRef.current = {
    variant,
    spec,
    events,
    currentTime,
    isPlaying,
    getLiveSongTime,
  };

  // Reset active particles & smooth hand state when switching song, track, transpose, or Guitarra/Baixo
  useEffect(() => {
    headNotesRef.current = [];
    sparksRef.current = [];
    triggeredUidsRef.current.clear();
    smoothNeckPosRef.current = 0.26;
    smoothFretStringRef.current = Math.floor(spec.stringCount / 2);
    smoothPickStringRef.current = Math.floor(spec.stringCount / 2);
    smoothPickSwingRef.current = 0;
    smoothEnergyRef.current = 0;
    prevSongTimeRef.current = stateRef.current.getLiveSongTime();
    wakeLoopRef.current();
  }, [events, spec.stringCount, variant]);

  useEffect(() => {
    wakeLoopRef.current();
  }, [isPlaying, currentTime]);

  // MOUNT ONCE: High-FPS Rock Guitarist / Bassist Stage Renderer
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;
    let backdropCanvas: HTMLCanvasElement | null = null;

    // Build dramatic warm-amber / magenta / cyan radial concert stage backdrop matching the reference image!
    const buildStageBackdrop = (width: number, height: number, dpr: number) => {
      const off = document.createElement('canvas');
      off.width = Math.floor(width * dpr);
      off.height = Math.floor(height * dpr);
      const bctx = off.getContext('2d', { alpha: false });
      if (!bctx) return off;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cx = width * 0.5;
      const cy = height * 0.44;
      const unit = Math.min(height, width * 0.78);
      const floorY = height * 0.875;

      // 1. Deep midnight navy-indigo ambient stage field
      const bg = bctx.createRadialGradient(cx, cy, unit * 0.08, cx, cy, Math.max(width, height) * 0.78);
      bg.addColorStop(0, '#2B163A');
      bg.addColorStop(0.38, '#171030');
      bg.addColorStop(0.75, '#0B0F26');
      bg.addColorStop(1, '#060818');
      bctx.fillStyle = bg;
      bctx.fillRect(0, 0, width, height);

      // 2. Explosive golden-amber (left), rose-magenta (center), and electric cyan-blue (upper-right) light clouds
      bctx.save();
      bctx.globalCompositeOperation = 'lighter';

      const amberGlow = bctx.createRadialGradient(
        cx - unit * 0.28,
        cy + unit * 0.04,
        unit * 0.02,
        cx - unit * 0.24,
        cy + unit * 0.02,
        unit * 0.58
      );
      amberGlow.addColorStop(0, 'rgba(254, 215, 102, 0.78)');
      amberGlow.addColorStop(0.32, 'rgba(245, 158, 11, 0.46)');
      amberGlow.addColorStop(0.68, 'rgba(234, 88, 12, 0.16)');
      amberGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = amberGlow;
      bctx.fillRect(0, 0, width, floorY);

      const magentaGlow = bctx.createRadialGradient(
        cx + unit * 0.14,
        cy + unit * 0.08,
        unit * 0.02,
        cx + unit * 0.12,
        cy + unit * 0.06,
        unit * 0.46
      );
      magentaGlow.addColorStop(0, 'rgba(255, 180, 235, 0.72)');
      magentaGlow.addColorStop(0.34, 'rgba(236, 72, 153, 0.44)');
      magentaGlow.addColorStop(0.7, 'rgba(168, 85, 247, 0.15)');
      magentaGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = magentaGlow;
      bctx.fillRect(0, 0, width, floorY);

      const cyanGlow = bctx.createRadialGradient(
        cx + unit * 0.34,
        cy - unit * 0.22,
        unit * 0.02,
        cx + unit * 0.32,
        cy - unit * 0.18,
        unit * 0.48
      );
      cyanGlow.addColorStop(0, 'rgba(125, 211, 252, 0.55)');
      cyanGlow.addColorStop(0.4, 'rgba(56, 189, 248, 0.26)');
      cyanGlow.addColorStop(0.78, 'rgba(37, 99, 235, 0.09)');
      cyanGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = cyanGlow;
      bctx.fillRect(0, 0, width, floorY);

      // 3. Sharp concert starburst light beams radiating from behind the guitarist
      const rays: Array<{ angle: number; len: number; width: number; color: string; alpha: number }> = [
        { angle: -2.52, len: 0.78, width: 2.6, color: '#FDE68A', alpha: 0.65 },
        { angle: -2.35, len: 0.64, width: 1.5, color: '#F59E0B', alpha: 0.5 },
        { angle: -2.76, len: 0.72, width: 3.2, color: '#FBBF24', alpha: 0.42 },
        { angle: 2.86, len: 0.68, width: 2.2, color: '#FB923C', alpha: 0.45 },
        { angle: 2.48, len: 0.72, width: 2.4, color: '#FDE68A', alpha: 0.52 },
        { angle: 2.22, len: 0.58, width: 1.4, color: '#F59E0B', alpha: 0.38 },
        { angle: -0.78, len: 0.75, width: 2.8, color: '#38BDF8', alpha: 0.55 },
        { angle: -0.56, len: 0.82, width: 1.8, color: '#7DD3FC', alpha: 0.48 },
        { angle: -0.34, len: 0.7, width: 2.4, color: '#EC4899', alpha: 0.45 },
        { angle: 0.42, len: 0.68, width: 2.2, color: '#F472B6', alpha: 0.55 },
        { angle: 0.72, len: 0.74, width: 2.8, color: '#EC4899', alpha: 0.5 },
        { angle: 0.96, len: 0.6, width: 1.6, color: '#C084FC', alpha: 0.4 },
      ];
      for (const r of rays) {
        const x1 = cx + Math.cos(r.angle) * unit * 0.04;
        const y1 = cy + Math.sin(r.angle) * unit * 0.04;
        const x2 = cx + Math.cos(r.angle) * unit * r.len;
        const y2 = cy + Math.sin(r.angle) * unit * r.len;
        const rg = bctx.createLinearGradient(x1, y1, x2, y2);
        rg.addColorStop(0, hexToRgba(r.color, r.alpha));
        rg.addColorStop(0.65, hexToRgba(r.color, r.alpha * 0.45));
        rg.addColorStop(1, hexToRgba(r.color, 0));
        bctx.beginPath();
        bctx.moveTo(x1, y1);
        bctx.lineTo(x2, y2);
        bctx.strokeStyle = rg;
        bctx.lineWidth = r.width;
        bctx.stroke();
      }

      // 4. Translucent overlapping bokeh circles & thin luminous orbital rings (signature reference motif!)
      const bokehs = [
        { dx: -0.25, dy: -0.02, r: 0.14, color: '#FBBF24', a: 0.16 },
        { dx: -0.34, dy: 0.08, r: 0.09, color: '#FB923C', a: 0.18 },
        { dx: -0.18, dy: 0.14, r: 0.13, color: '#FDE68A', a: 0.14 },
        { dx: 0.18, dy: -0.04, r: 0.18, color: '#EC4899', a: 0.15 },
        { dx: 0.28, dy: -0.15, r: 0.12, color: '#38BDF8', a: 0.17 },
        { dx: 0.12, dy: 0.14, r: 0.11, color: '#F472B6', a: 0.16 },
        { dx: 0.36, dy: -0.02, r: 0.08, color: '#60A5FA', a: 0.14 },
      ];
      for (const bk of bokehs) {
        bctx.beginPath();
        bctx.arc(cx + bk.dx * unit, cy + bk.dy * unit, bk.r * unit, 0, Math.PI * 2);
        bctx.fillStyle = hexToRgba(bk.color, bk.a);
        bctx.fill();
      }

      // Delicate luminous orbital arcs behind silhouette
      const rings = [
        { dx: -0.12, dy: 0.02, r: 0.22, color: '#FDE68A', a: 0.28 },
        { dx: 0.14, dy: -0.06, r: 0.25, color: '#7DD3FC', a: 0.26 },
        { dx: 0.18, dy: 0.12, r: 0.15, color: '#F472B6', a: 0.3 },
      ];
      for (const rn of rings) {
        bctx.beginPath();
        bctx.arc(cx + rn.dx * unit, cy + rn.dy * unit, rn.r * unit, 0, Math.PI * 2);
        bctx.strokeStyle = hexToRgba(rn.color, rn.a);
        bctx.lineWidth = 1.1;
        bctx.stroke();
      }

      // Subtle floating dust sparks in background
      for (let i = 0; i < 36; i++) {
        const s1 = Math.sin(i * 19.31 + 0.7) * 43758.5453;
        const s2 = Math.sin(i * 73.17 + 2.1) * 29431.1234;
        const rx = (s1 - Math.floor(s1) - 0.5) * unit * 1.15;
        const ry = (s2 - Math.floor(s2) - 0.5) * unit * 0.85;
        const palette = ['#FDE68A', '#F472B6', '#7DD3FC', '#FFFFFF'];
        bctx.beginPath();
        bctx.arc(cx + rx, cy + ry, 1.2 + (i % 3) * 0.9, 0, Math.PI * 2);
        bctx.fillStyle = hexToRgba(palette[i % palette.length], 0.55);
        bctx.fill();
      }
      bctx.restore();

      // 5. Reflective dark stage floor with soft warm-amber / magenta horizon spill
      const floorGrad = bctx.createLinearGradient(0, floorY, 0, height);
      floorGrad.addColorStop(0, '#1B1430');
      floorGrad.addColorStop(0.22, '#0D0E21');
      floorGrad.addColorStop(1, '#050610');
      bctx.fillStyle = floorGrad;
      bctx.fillRect(0, floorY, width, height - floorY);

      bctx.save();
      bctx.globalCompositeOperation = 'lighter';
      const spillL = bctx.createRadialGradient(
        cx - unit * 0.12,
        floorY,
        4,
        cx - unit * 0.12,
        floorY + unit * 0.04,
        unit * 0.34
      );
      spillL.addColorStop(0, 'rgba(245, 158, 11, 0.32)');
      spillL.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = spillL;
      bctx.fillRect(0, floorY, width, height - floorY);

      const spillR = bctx.createRadialGradient(
        cx + unit * 0.18,
        floorY,
        4,
        cx + unit * 0.18,
        floorY + unit * 0.04,
        unit * 0.32
      );
      spillR.addColorStop(0, 'rgba(236, 72, 153, 0.24)');
      spillR.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = spillR;
      bctx.fillRect(0, floorY, width, height - floorY);
      bctx.restore();

      // Subtle horizon seam line
      bctx.beginPath();
      bctx.moveTo(0, floorY);
      bctx.lineTo(width, floorY);
      bctx.strokeStyle = 'rgba(244, 180, 140, 0.18)';
      bctx.lineWidth = 1;
      bctx.stroke();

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
        backdropCanvas = buildStageBackdrop(width, height, dpr);
      }
      sizeRef.current = { width, height, dpr };
    };

    const drawFourPointStar = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = color === '#FFFFFF' ? `rgba(255,255,255,${alpha})` : hexToRgba(color, alpha);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : r * 0.25;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const spawnHeadNoteBurst = (
      ev: StringNoteEvent,
      headCenter: Point2D,
      unit: number,
      hasTopHat: boolean
    ) => {
      // Spawn vibrant musical note emerging directly around & above the musician's head (or top hat)!
      const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.35; // Fan arc around the top/sides of head
      const spawnR = unit * (hasTopHat ? 0.088 : 0.072);
      const sx = headCenter.x + Math.cos(angle) * spawnR;
      const sy = headCenter.y - unit * (hasTopHat ? 0.062 : 0.02) + Math.sin(angle) * spawnR * 0.62;
      const speed = unit * (0.14 + ev.velocity * 0.1);

      if (headNotesRef.current.length < 36) {
        headNotesRef.current.push({
          x: sx,
          y: sy,
          vx: Math.cos(angle) * speed * 0.85,
          vy: -Math.abs(Math.sin(angle) * speed) - unit * 0.06,
          wobblePhase: Math.random() * Math.PI * 2,
          size: unit * (0.046 + ev.velocity * 0.022),
          rotation: (Math.random() - 0.5) * 0.28,
          vRot: (Math.random() - 0.5) * 0.5,
          glyph: ev.glyph,
          noteName: ev.noteName,
          fretLabel: ev.fret === 0 ? 'Solta' : `Casa ${ev.fret}`,
          color: ev.color,
          life: 0,
          maxLife: 1.45 + Math.random() * 0.55,
        });
      }

      // Cosmic crown sparks around head
      const sparkPalette = [ev.color, '#FDE68A', '#EC4899', '#38BDF8', '#FFFFFF'];
      for (let i = 0; i < 6; i++) {
        if (sparksRef.current.length > 140) break;
        const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.9;
        const spSpeed = unit * (0.12 + Math.random() * 0.24);
        sparksRef.current.push({
          x: headCenter.x + Math.cos(a) * unit * 0.06,
          y: headCenter.y + Math.sin(a) * unit * 0.05,
          vx: Math.cos(a) * spSpeed,
          vy: Math.sin(a) * spSpeed - unit * 0.04,
          size: 2 + Math.random() * 4.2,
          isStar: i % 2 === 0,
          color: sparkPalette[i % sparkPalette.length],
          life: 0,
          maxLife: 0.65 + Math.random() * 0.65,
        });
      }
    };

    const buildCapsulePath = (a: Point2D, b: Point2D, rA: number, rB: number) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      ctx.beginPath();
      ctx.moveTo(a.x + nx * rA, a.y + ny * rA);
      ctx.lineTo(b.x + nx * rB, b.y + ny * rB);
      ctx.arc(b.x, b.y, rB, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
      ctx.lineTo(a.x - nx * rA, a.y - ny * rA);
      ctx.arc(a.x, a.y, rA, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
      ctx.closePath();
    };

    const drawTaperedLimb = (
      a: Point2D,
      b: Point2D,
      rA: number,
      rB: number,
      rimColor: string
    ) => {
      buildCapsulePath(a, b, rA, rB);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 1.35;
      ctx.stroke();
    };

    /**
     * Draws a seamlessly articulated 2-bone arm (shoulder -> elbow -> hand)
     * with a unified outer rim contour so all joints stay tightly linked with zero seam gaps.
     */
    const drawArticulatedArm = (
      shoulder: Point2D,
      elbow: Point2D,
      hand: Point2D,
      rShoulder: number,
      rElbow: number,
      rWrist: number,
      rimColor: string
    ) => {
      // Pass 1: Outer luminous rim light around upper arm, elbow joint, and forearm
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      buildCapsulePath(shoulder, elbow, rShoulder, rElbow);
      ctx.stroke();

      buildCapsulePath(elbow, hand, rElbow, rWrist);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, rElbow, 0, Math.PI * 2);
      ctx.stroke();

      // Pass 2: Unified dark silhouette fill masking internal joint overlap lines
      ctx.fillStyle = '#04040A';
      buildCapsulePath(shoulder, elbow, rShoulder, rElbow);
      ctx.fill();

      buildCapsulePath(elbow, hand, rElbow, rWrist);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, rElbow, 0, Math.PI * 2);
      ctx.fill();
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
        variant: activeVariant,
        spec: activeSpec,
        events: noteEvents,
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
        headNotesRef.current = [];
        sparksRef.current = [];
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Evaluate live string activity & ergonomic fret/pick targets
      const snap = evaluateStringInstrumentAtTime(noteEvents, activeVariant, liveTime);

      // Fast, natural spring-damped hand gliding along neck & across strings
      const neckLerp = 1 - Math.exp(-dt * 15);
      smoothNeckPosRef.current += (snap.targetFretNeckPos - smoothNeckPosRef.current) * neckLerp;
      smoothFretStringRef.current +=
        (snap.targetFretString - smoothFretStringRef.current) * (1 - Math.exp(-dt * 18));
      smoothPickStringRef.current +=
        (snap.targetPickString - smoothPickStringRef.current) * (1 - Math.exp(-dt * 20));
      smoothPickSwingRef.current +=
        (snap.pickImpulse - smoothPickSwingRef.current) * (1 - Math.exp(-dt * 24));
      smoothEnergyRef.current +=
        (snap.energy - smoothEnergyRef.current) * (1 - Math.exp(-dt * 10));

      const cx = width * 0.5;
      const floorY = height * 0.875;
      const unit = Math.min(height, width * 0.78);
      const phaseSec = playing ? nowMs * 0.001 : liveTime;

      // Subtle live rock stage sway & head nod synced to energy
      const swayX = Math.sin(phaseSec * 3.2) * unit * 0.006 * (0.25 + smoothEnergyRef.current);
      const grooveBob = Math.abs(Math.sin(phaseSec * 3.2)) * unit * 0.006 * smoothEnergyRef.current;
      const headNod = Math.sin(phaseSec * 6.4) * 0.045 * smoothEnergyRef.current;

      // 1. BLIT CACHED CONCERT STAGE BACKDROP + DYNAMIC LIVE ENERGY PULSE
      if (backdropCanvas) {
        ctx.drawImage(backdropCanvas, 0, 0, width, height);
      } else {
        ctx.fillStyle = '#07091B';
        ctx.fillRect(0, 0, width, height);
      }

      if (smoothEnergyRef.current > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulseR = unit * (0.34 + smoothEnergyRef.current * 0.16);
        const pg = ctx.createRadialGradient(cx, height * 0.44, 6, cx, height * 0.44, pulseR);
        pg.addColorStop(0, hexToRgba(snap.primaryColor, smoothEnergyRef.current * 0.24));
        pg.addColorStop(0.55, hexToRgba('#EC4899', smoothEnergyRef.current * 0.1));
        pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(cx, height * 0.44, pulseR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Key anatomical anchor points (scaled cleanly to unit, matching reference full-body power stance)
      const hipCenter: Point2D = { x: cx + swayX * 0.5, y: floorY - unit * 0.365 + grooveBob };
      const torsoTop: Point2D = { x: cx - unit * 0.015 + swayX, y: floorY - unit * 0.625 + grooveBob };
      const leftShoulder: Point2D = { x: torsoTop.x - unit * 0.088, y: torsoTop.y + unit * 0.032 };
      const rightShoulder: Point2D = { x: torsoTop.x + unit * 0.072, y: torsoTop.y + unit * 0.036 };
      const headCenter: Point2D = { x: torsoTop.x + unit * 0.015, y: torsoTop.y - unit * 0.088 + grooveBob * 0.4 };

      const leftFoot: Point2D = { x: cx - unit * 0.19, y: floorY - unit * 0.01 };
      const rightFoot: Point2D = { x: cx + unit * 0.158, y: floorY - unit * 0.015 };
      const leftKnee: Point2D = { x: cx - unit * 0.115 + swayX * 0.25, y: floorY - unit * 0.185 + grooveBob * 0.4 };
      const rightKnee: Point2D = { x: cx + unit * 0.155 + swayX * 0.35, y: floorY - unit * 0.195 + grooveBob * 0.4 };

      // 2. INSTRUMENT GEOMETRY & LOCAL->WORLD TRANSFORM (matching reference diagonal rock slant!)
      const isBass = activeVariant === 'bass';
      const instAngle = -0.53; // ~-30.4 deg upward-right from body to headstock
      const cosI = Math.cos(instAngle);
      const sinI = Math.sin(instAngle);
      // Anchor bridge/pickup body area right across musician's waist/ribs
      const instOrigin: Point2D = {
        x: cx - unit * 0.055 + swayX * 0.9,
        y: floorY - unit * 0.405 + grooveBob * 0.85,
      };
      const instToWorld = (lx: number, ly: number): Point2D => ({
        x: instOrigin.x + lx * cosI - ly * sinI,
        y: instOrigin.y + lx * sinI + ly * cosI,
      });

      // Authentic ergonomic dimensions: Bass has longer scale length & wider string spacing than Guitar
      const bridgeX = -unit * 0.058;
      const bodyNeckJointX = unit * 0.095; // Fret 22 (highest pitch, closest to body!)
      const nutX = isBass ? unit * 0.425 : unit * 0.365; // Fret 0 (lowest pitch, closest to headstock!)
      const fretboardLen = nutX - bodyNeckJointX;
      const neckHalfWBody = unit * (isBass ? 0.022 : 0.021);
      const neckHalfWNut = unit * (isBass ? 0.0155 : 0.0145);

      const getNeckHalfWidthAtX = (lx: number) => {
        const t = Math.max(0, Math.min(1, (lx - bodyNeckJointX) / Math.max(1, fretboardLen)));
        return neckHalfWBody + (neckHalfWNut - neckHalfWBody) * t;
      };

      // Convert neckPos (0 = headstock nut, 1 = 22nd fret closest to body) -> local X coordinate!
      const neckPosToLocalX = (neckPos: number) => nutX - neckPos * fretboardLen;

      // Convert stringIndex (0 = thickest low E top edge, N-1 = thinnest high string bottom edge) -> local Y!
      const stringIndexToLocalY = (sIdx: number, lx: number) => {
        const halfW = getNeckHalfWidthAtX(Math.max(bodyNeckJointX, Math.min(nutX, lx))) * 0.82;
        if (activeSpec.stringCount <= 1) return 0;
        const frac = sIdx / (activeSpec.stringCount - 1);
        return -halfW + frac * halfW * 2;
      };

      // Spawn new head-halo musical notes right when MIDI notes begin!
      for (let i = 0; i < noteEvents.length; i++) {
        const ev = noteEvents[i];
        if (ev.time > liveTime + 0.02) break;
        if (ev.time >= liveTime - 0.1 && !triggeredUidsRef.current.has(ev.uid)) {
          triggeredUidsRef.current.add(ev.uid);
          spawnHeadNoteBurst(ev, headCenter, unit, !isBass);
        }
      }

      // Compute exact 2-bone IK targets for BOTH arms!
      // Fretting arm (viewer's right arm) reaches directly onto (smoothFretString, smoothNeckPos) on the neck!
      const fretLocalX = neckPosToLocalX(smoothNeckPosRef.current);
      const fretLocalY = stringIndexToLocalY(smoothFretStringRef.current, fretLocalX);
      const fretHandTarget = instToWorld(fretLocalX, fretLocalY + unit * 0.012);

      // Picking arm (viewer's left arm) aims right over the pickups at the struck string with crisp pluck motion!
      const pickLocalX = unit * (isBass ? 0.015 : 0.005);
      const pickBaseY = stringIndexToLocalY(smoothPickStringRef.current, bodyNeckJointX);
      const pickStrokeOffset = smoothPickSwingRef.current * unit * 0.022;
      const pickHandTarget = instToWorld(pickLocalX, pickBaseY + pickStrokeOffset);

      const upperArmLen = unit * 0.145;
      const lowerArmLen = unit * 0.148;
      // Right arm (fretting hand) bends elbow downward beneath neck (+1);
      // Left arm (picking/strumming hand) bends elbow outward to the left (+1) away from torso!
      const fretArmIK = solveTwoBoneIK(rightShoulder, fretHandTarget, upperArmLen, lowerArmLen, 1);
      const pickArmIK = solveTwoBoneIK(leftShoulder, pickHandTarget, upperArmLen * 0.96, lowerArmLen * 0.98, 1);

      // 3. SOFT FLOOR REFLECTION UNDER SNEAKERS
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = '#03040A';
      ctx.beginPath();
      ctx.ellipse(leftFoot.x, floorY + unit * 0.032, unit * 0.042, unit * 0.022, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(rightFoot.x + unit * 0.02, floorY + unit * 0.032, unit * 0.068, unit * 0.02, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const rimWarm = 'rgba(248, 175, 132, 0.58)';
      const rimRose = 'rgba(244, 114, 182, 0.45)';

      // 4. DRAW BACK FRETTING ARM (behind neck) — seamlessly connected shoulder -> elbow -> wrist
      drawArticulatedArm(
        rightShoulder,
        fretArmIK.elbow,
        fretArmIK.hand,
        unit * 0.029,
        unit * 0.023,
        unit * 0.016,
        rimRose
      );

      // 5. DRAW SILHOUETTED ROCK MUSICIAN LEGS, JEANS & SNEAKERS
      // Left leg (wide planted left)
      drawTaperedLimb(
        { x: hipCenter.x - unit * 0.042, y: hipCenter.y },
        leftKnee,
        unit * 0.048,
        unit * 0.033,
        rimWarm
      );
      drawTaperedLimb(leftKnee, { x: leftFoot.x, y: leftFoot.y - unit * 0.02 }, unit * 0.033, unit * 0.023, rimWarm);

      // Right leg (bent wide right)
      drawTaperedLimb(
        { x: hipCenter.x + unit * 0.044, y: hipCenter.y - unit * 0.004 },
        rightKnee,
        unit * 0.049,
        unit * 0.034,
        rimRose
      );
      drawTaperedLimb(rightKnee, { x: rightFoot.x, y: rightFoot.y - unit * 0.018 }, unit * 0.034, unit * 0.024, rimRose);

      // Left sneaker (facing forward-left)
      ctx.beginPath();
      ctx.ellipse(leftFoot.x - unit * 0.005, leftFoot.y - unit * 0.004, unit * 0.028, unit * 0.018, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimWarm;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Right sneaker (profile pointing right, with subtle lace detail)
      ctx.beginPath();
      ctx.moveTo(rightFoot.x - unit * 0.024, rightFoot.y - unit * 0.026);
      ctx.lineTo(rightFoot.x + unit * 0.022, rightFoot.y - unit * 0.024);
      ctx.quadraticCurveTo(rightFoot.x + unit * 0.072, rightFoot.y - unit * 0.012, rightFoot.x + unit * 0.076, rightFoot.y + unit * 0.004);
      ctx.lineTo(rightFoot.x - unit * 0.026, rightFoot.y + unit * 0.006);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimRose;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 6. DRAW TORSO, T-SHIRT & GUITAR STRAP
      ctx.beginPath();
      ctx.moveTo(leftShoulder.x - unit * 0.018, leftShoulder.y - unit * 0.006);
      ctx.quadraticCurveTo(torsoTop.x, torsoTop.y - unit * 0.015, rightShoulder.x + unit * 0.018, rightShoulder.y);
      // Right T-shirt sleeve
      ctx.lineTo(rightShoulder.x + unit * 0.042, rightShoulder.y + unit * 0.068);
      ctx.lineTo(rightShoulder.x + unit * 0.002, rightShoulder.y + unit * 0.088);
      // Right waist & hip
      ctx.quadraticCurveTo(hipCenter.x + unit * 0.076, hipCenter.y - unit * 0.06, hipCenter.x + unit * 0.086, hipCenter.y + unit * 0.02);
      ctx.lineTo(hipCenter.x - unit * 0.084, hipCenter.y + unit * 0.02);
      // Left waist & sleeve
      ctx.quadraticCurveTo(hipCenter.x - unit * 0.082, hipCenter.y - unit * 0.08, leftShoulder.x - unit * 0.008, leftShoulder.y + unit * 0.084);
      ctx.lineTo(leftShoulder.x - unit * 0.052, leftShoulder.y + unit * 0.064);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimWarm;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Neck & Guitar Strap over right shoulder
      ctx.beginPath();
      ctx.moveTo(torsoTop.x - unit * 0.022, torsoTop.y + unit * 0.012);
      ctx.lineTo(headCenter.x - unit * 0.025, headCenter.y + unit * 0.04);
      ctx.lineTo(headCenter.x + unit * 0.018, headCenter.y + unit * 0.045);
      ctx.lineTo(torsoTop.x + unit * 0.026, torsoTop.y + unit * 0.012);
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();

      // Guitar strap ribbon running over right shoulder to guitar body
      const strapTop = { x: rightShoulder.x - unit * 0.032, y: rightShoulder.y - unit * 0.016 };
      const strapBot = instToWorld(unit * 0.075, -unit * 0.065);
      ctx.beginPath();
      ctx.moveTo(strapTop.x - unit * 0.01, strapTop.y);
      ctx.lineTo(strapTop.x + unit * 0.01, strapTop.y);
      ctx.lineTo(strapBot.x + unit * 0.01, strapBot.y);
      ctx.lineTo(strapBot.x - unit * 0.01, strapBot.y);
      ctx.closePath();
      ctx.fillStyle = '#0B0914';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.7)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // 7. DRAW HEAD, HAIR & (FOR GUITARIST) ICONIC ROCK TOP HAT (CARTOLA) + LONG FLOWING HAIR
      ctx.save();
      ctx.translate(headCenter.x, headCenter.y);
      ctx.rotate(0.14 + headNod); // Looking down-right intently at the fretboard!

      // Radiant live head aura halo when notes are sounding
      if (smoothEnergyRef.current > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const auraY = isBass ? -unit * 0.02 : -unit * 0.055;
        const hg = ctx.createRadialGradient(0, auraY, unit * 0.02, 0, auraY, unit * 0.155);
        hg.addColorStop(0, hexToRgba(snap.primaryColor, smoothEnergyRef.current * 0.34));
        hg.addColorStop(0.6, hexToRgba('#F59E0B', smoothEnergyRef.current * 0.12));
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(0, auraY, unit * 0.155, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (!isBass) {
        // GUITARIST: Long voluminous wavy rock hair cascading over shoulders + rock top hat (cartola)!
        const hairSway = Math.sin(phaseSec * 4.8) * unit * 0.008 * (0.25 + smoothEnergyRef.current);

        // 7A. Full back & shoulder-length curly mane behind face
        ctx.beginPath();
        ctx.moveTo(-unit * 0.048, -unit * 0.036);
        // Left flowing waves down past neck & over left shoulder
        ctx.bezierCurveTo(
          -unit * 0.095,
          -unit * 0.015,
          -unit * 0.102 + hairSway * 0.5,
          unit * 0.042,
          -unit * 0.088 + hairSway,
          unit * 0.088
        );
        ctx.quadraticCurveTo(
          -unit * 0.098 + hairSway * 1.2,
          unit * 0.125,
          -unit * 0.068 + hairSway * 1.3,
          unit * 0.148
        );
        // Scalloped curly lower hair tips sweeping across back of shoulders
        ctx.quadraticCurveTo(-unit * 0.045 + hairSway, unit * 0.162, -unit * 0.026 + hairSway * 0.8, unit * 0.142);
        ctx.quadraticCurveTo(-unit * 0.004 + hairSway * 0.6, unit * 0.16, unit * 0.022 + hairSway * 0.5, unit * 0.138);
        ctx.quadraticCurveTo(unit * 0.052 + hairSway * 0.7, unit * 0.148, unit * 0.068 + hairSway * 0.8, unit * 0.118);
        // Right voluminous curls curving up toward temple & hat brim
        ctx.bezierCurveTo(
          unit * 0.082 + hairSway * 0.4,
          unit * 0.082,
          unit * 0.076,
          unit * 0.022,
          unit * 0.052,
          -unit * 0.036
        );
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Face profile & chin framed by the long curls
        ctx.beginPath();
        ctx.ellipse(unit * 0.008, unit * 0.008, unit * 0.035, unit * 0.047, -0.1, 0, Math.PI * 2);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.65)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // 7B. Front cascading side locks framing cheeks (classic rock guitarist look)
        // Left front lock
        ctx.beginPath();
        ctx.moveTo(-unit * 0.044, -unit * 0.034);
        ctx.quadraticCurveTo(-unit * 0.068, unit * 0.015, -unit * 0.058 + hairSway * 0.7, unit * 0.078);
        ctx.quadraticCurveTo(-unit * 0.044 + hairSway * 0.9, unit * 0.125, -unit * 0.018 + hairSway * 0.7, unit * 0.132);
        ctx.quadraticCurveTo(-unit * 0.026 + hairSway * 0.4, unit * 0.075, -unit * 0.016, unit * 0.016);
        ctx.quadraticCurveTo(-unit * 0.014, -unit * 0.018, -unit * 0.022, -unit * 0.034);
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.62)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Right front lock draping beside jawline
        ctx.beginPath();
        ctx.moveTo(unit * 0.034, -unit * 0.034);
        ctx.quadraticCurveTo(unit * 0.064, unit * 0.008, unit * 0.054 + hairSway * 0.6, unit * 0.072);
        ctx.quadraticCurveTo(unit * 0.048 + hairSway * 0.8, unit * 0.112, unit * 0.03 + hairSway * 0.7, unit * 0.12);
        ctx.quadraticCurveTo(unit * 0.036 + hairSway * 0.3, unit * 0.066, unit * 0.028, unit * 0.014);
        ctx.quadraticCurveTo(unit * 0.024, -unit * 0.014, unit * 0.018, -unit * 0.034);
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.54)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Delicate flowing curl highlight strands inside the dark mane
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.42)';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(-unit * 0.062, -unit * 0.01);
        ctx.bezierCurveTo(-unit * 0.082, unit * 0.035, -unit * 0.066 + hairSway, unit * 0.082, -unit * 0.074 + hairSway, unit * 0.128);
        ctx.moveTo(-unit * 0.04, unit * 0.006);
        ctx.bezierCurveTo(-unit * 0.052, unit * 0.048, -unit * 0.038 + hairSway * 0.7, unit * 0.09, -unit * 0.044 + hairSway * 0.8, unit * 0.132);
        ctx.moveTo(unit * 0.046, -unit * 0.004);
        ctx.bezierCurveTo(unit * 0.064, unit * 0.038, unit * 0.052 + hairSway * 0.6, unit * 0.074, unit * 0.056 + hairSway * 0.7, unit * 0.106);
        ctx.stroke();

        // 7C. ICONIC ROCK TOP HAT (CARTOLA) resting stylishly on top of the long hair!
        ctx.save();
        ctx.rotate(-0.07); // Subtle rebellious rock tilt

        // Tall slightly flared cylindrical crown of the top hat
        ctx.beginPath();
        ctx.moveTo(-unit * 0.042, -unit * 0.038);
        ctx.quadraticCurveTo(-unit * 0.047, -unit * 0.078, -unit * 0.052, -unit * 0.114);
        ctx.quadraticCurveTo(0, -unit * 0.123, unit * 0.052, -unit * 0.114);
        ctx.quadraticCurveTo(unit * 0.047, -unit * 0.078, unit * 0.042, -unit * 0.038);
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.82)';
        ctx.lineWidth = 1.45;
        ctx.stroke();

        // Hatband ribbon around base of crown with subtle metallic rock buckle/studs
        ctx.beginPath();
        ctx.moveTo(-unit * 0.043, -unit * 0.054);
        ctx.quadraticCurveTo(0, -unit * 0.048, unit * 0.043, -unit * 0.054);
        ctx.lineTo(unit * 0.042, -unit * 0.04);
        ctx.quadraticCurveTo(0, -unit * 0.034, -unit * 0.042, -unit * 0.04);
        ctx.closePath();
        ctx.fillStyle = '#140C1E';
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 140, 0.78)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Subtle rock band studs / concho accents along the hatband
        for (let s = -1; s <= 1; s++) {
          ctx.beginPath();
          ctx.arc(s * unit * 0.02, -unit * 0.045, unit * 0.0036, 0, Math.PI * 2);
          ctx.fillStyle = s === 0 ? 'rgba(253, 230, 138, 0.92)' : 'rgba(248, 175, 132, 0.75)';
          ctx.fill();
        }

        // Curved sculpted brim of the top hat
        ctx.beginPath();
        ctx.moveTo(-unit * 0.082, -unit * 0.041);
        ctx.quadraticCurveTo(-unit * 0.045, -unit * 0.026, 0, -unit * 0.028);
        ctx.quadraticCurveTo(unit * 0.045, -unit * 0.026, unit * 0.082, -unit * 0.041);
        ctx.quadraticCurveTo(unit * 0.072, -unit * 0.048, unit * 0.042, -unit * 0.042);
        ctx.quadraticCurveTo(0, -unit * 0.036, -unit * 0.042, -unit * 0.042);
        ctx.quadraticCurveTo(-unit * 0.072, -unit * 0.048, -unit * 0.082, -unit * 0.041);
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.88)';
        ctx.lineWidth = 1.45;
        ctx.stroke();

        // Subtle rim shine along crown top & right edge
        ctx.beginPath();
        ctx.moveTo(-unit * 0.045, -unit * 0.111);
        ctx.quadraticCurveTo(0, -unit * 0.119, unit * 0.045, -unit * 0.111);
        ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
        ctx.lineWidth = 1.05;
        ctx.stroke();

        ctx.restore();
      } else {
        // BASSIST: Keep original tousled short-wavy rock hair silhouette
        ctx.beginPath();
        ctx.ellipse(unit * 0.008, unit * 0.008, unit * 0.036, unit * 0.048, -0.1, 0, Math.PI * 2);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.65)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(-unit * 0.046, unit * 0.048);
        ctx.quadraticCurveTo(-unit * 0.072, unit * 0.025, -unit * 0.058, unit * 0.002);
        ctx.quadraticCurveTo(-unit * 0.076, -unit * 0.02, -unit * 0.052, -unit * 0.042);
        ctx.quadraticCurveTo(-unit * 0.042, -unit * 0.074, 0, -unit * 0.074);
        ctx.quadraticCurveTo(unit * 0.048, -unit * 0.076, unit * 0.068, -unit * 0.035);
        ctx.quadraticCurveTo(unit * 0.082, -unit * 0.015, unit * 0.058, unit * 0.005);
        ctx.quadraticCurveTo(unit * 0.052, -unit * 0.018, unit * 0.032, -unit * 0.026);
        ctx.quadraticCurveTo(unit * 0.008, -unit * 0.024, -unit * 0.012, -unit * 0.004);
        ctx.quadraticCurveTo(-unit * 0.022, unit * 0.028, -unit * 0.016, unit * 0.052);
        ctx.closePath();
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.68)';
        ctx.lineWidth = 1.35;
        ctx.stroke();

        // Subtle wavy hair highlight strokes inside silhouette
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-unit * 0.032, -unit * 0.044);
        ctx.quadraticCurveTo(unit * 0.004, -unit * 0.062, unit * 0.042, -unit * 0.036);
        ctx.moveTo(-unit * 0.046, -unit * 0.016);
        ctx.quadraticCurveTo(-unit * 0.01, -unit * 0.042, unit * 0.032, -unit * 0.02);
        ctx.stroke();
      }
      ctx.restore();

      // 8. DRAW ELECTRIC GUITAR (6 STRINGS) OR ELECTRIC BASS (4 STRINGS)
      ctx.save();
      ctx.translate(instOrigin.x, instOrigin.y);
      ctx.rotate(instAngle);

      // 8A. Double-Cutaway Body Silhouette (Guitar vs deeper Bass body horns)
      const hornTopX = isBass ? unit * 0.145 : unit * 0.115;
      const hornBotX = isBass ? unit * 0.105 : unit * 0.095;
      const bodyBackX = isBass ? -unit * 0.162 : -unit * 0.148;
      const bodyH = isBass ? unit * 0.106 : unit * 0.102;

      ctx.beginPath();
      ctx.moveTo(bodyNeckJointX, -neckHalfWBody);
      // Upper horn curving right around strap button
      ctx.bezierCurveTo(
        hornTopX + unit * 0.012,
        -bodyH * 0.58,
        hornTopX - unit * 0.005,
        -bodyH * 0.96,
        unit * 0.04,
        -bodyH * 0.85
      );
      // Upper waist dip & broad lower-left bout
      ctx.bezierCurveTo(
        -unit * 0.015,
        -bodyH * 0.62,
        -unit * 0.06,
        -bodyH * 1.06,
        bodyBackX,
        -bodyH * 0.62
      );
      ctx.bezierCurveTo(
        bodyBackX - unit * 0.034,
        0,
        bodyBackX - unit * 0.026,
        bodyH * 0.72,
        -unit * 0.065,
        bodyH * 1.02
      );
      // Lower waist & lower cutaway horn
      ctx.bezierCurveTo(
        -unit * 0.005,
        bodyH * 0.92,
        unit * 0.032,
        bodyH * 0.7,
        hornBotX,
        bodyH * 0.74
      );
      ctx.bezierCurveTo(
        hornBotX + unit * 0.024,
        bodyH * 0.45,
        bodyNeckJointX + unit * 0.012,
        neckHalfWBody * 1.5,
        bodyNeckJointX,
        neckHalfWBody
      );
      ctx.closePath();

      const bodyFill = ctx.createLinearGradient(bodyBackX, -bodyH, hornTopX, bodyH);
      bodyFill.addColorStop(0, '#05050C');
      bodyFill.addColorStop(0.65, '#090714');
      bodyFill.addColorStop(1, '#120A1E');
      ctx.fillStyle = bodyFill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 140, 0.82)';
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Inner sculpted bevel highlight along body edge
      ctx.beginPath();
      ctx.arc(-unit * 0.078, bodyH * 0.14, bodyH * 0.68, 0.65, 2.35);
      ctx.strokeStyle = 'rgba(251, 191, 140, 0.35)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Bridge & Tailpiece
      ctx.fillStyle = '#181426';
      ctx.strokeStyle = 'rgba(251, 191, 140, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bridgeX - unit * 0.018, -unit * 0.032, unit * 0.032, unit * 0.064, 3);
      ctx.fill();
      ctx.stroke();

      // Pickups (Dual humbuckers for Guitar; Split-coil P-Bass + J-Bass pickup for Bass!)
      if (isBass) {
        // Split-coil bass pickup + slim bridge jazz pickup
        ctx.fillStyle = '#0D0B18';
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.68)';
        ctx.beginPath();
        ctx.roundRect(unit * 0.012, -unit * 0.028, unit * 0.022, unit * 0.026, 2);
        ctx.roundRect(unit * 0.026, unit * 0.002, unit * 0.022, unit * 0.026, 2);
        ctx.roundRect(-unit * 0.024, -unit * 0.03, unit * 0.016, unit * 0.06, 2);
        ctx.fill();
        ctx.stroke();
      } else {
        // Twin rock electric guitar humbucker pickups
        ctx.fillStyle = '#0D0B18';
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.68)';
        ctx.beginPath();
        ctx.roundRect(-unit * 0.022, -unit * 0.03, unit * 0.024, unit * 0.06, 2);
        ctx.roundRect(unit * 0.036, -unit * 0.029, unit * 0.024, unit * 0.058, 2);
        ctx.fill();
        ctx.stroke();
      }

      // Volume & tone control knobs on lower bout
      const knobCoords = [
        { x: -unit * 0.045, y: unit * 0.055 },
        { x: -unit * 0.005, y: unit * 0.062 },
        { x: -unit * 0.075, y: unit * 0.046 },
      ];
      for (const k of knobCoords) {
        ctx.beginPath();
        ctx.arc(k.x, k.y, unit * 0.0085, 0, Math.PI * 2);
        ctx.fillStyle = '#141122';
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 140, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // 8B. Sculpted Fretboard Neck (tapers smoothly from body joint up to nut!)
      ctx.beginPath();
      ctx.moveTo(bodyNeckJointX, -neckHalfWBody);
      ctx.lineTo(nutX, -neckHalfWNut);
      ctx.lineTo(nutX, neckHalfWNut);
      ctx.lineTo(bodyNeckJointX, neckHalfWBody);
      ctx.closePath();
      ctx.fillStyle = '#090713';
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 140, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 22 Logarithmically Spaced Metallic Frets (higher frets closer together near body!)
      const inlayFrets = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);
      for (let f = 0; f <= activeSpec.fretCount; f++) {
        const np = f === 0 ? 0 : fretToNeckPosition(f, activeSpec.fretCount);
        const fx = neckPosToLocalX(np);
        const hw = getNeckHalfWidthAtX(fx);

        ctx.beginPath();
        ctx.moveTo(fx, -hw);
        ctx.lineTo(fx, hw);
        ctx.strokeStyle = f === 0 ? '#FDE68A' : 'rgba(226, 232, 240, 0.42)';
        ctx.lineWidth = f === 0 ? 2.4 : 1.05;
        ctx.stroke();

        // Pearloid position marker inlays centered inside classic frets
        if (inlayFrets.has(f)) {
          const prevNp = f === 1 ? 0 : fretToNeckPosition(f - 1, activeSpec.fretCount);
          const midX = (fx + neckPosToLocalX(prevNp)) * 0.5;
          ctx.fillStyle = 'rgba(248, 250, 252, 0.34)';
          if (f === 12) {
            ctx.beginPath();
            ctx.arc(midX, -hw * 0.38, unit * 0.0028, 0, Math.PI * 2);
            ctx.arc(midX, hw * 0.38, unit * 0.0028, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(midX, 0, unit * 0.003, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 8C. Headstock & Tuning Pegs (6 pegs for Guitarra, 4 larger bass pegs for Baixo!)
      const headLen = unit * (isBass ? 0.098 : 0.088);
      ctx.beginPath();
      ctx.moveTo(nutX, -neckHalfWNut);
      ctx.lineTo(nutX + headLen * 0.32, -neckHalfWNut * 1.55);
      ctx.lineTo(nutX + headLen, -neckHalfWNut * 1.38);
      ctx.lineTo(nutX + headLen * 0.92, neckHalfWNut * 1.25);
      ctx.lineTo(nutX + headLen * 0.28, neckHalfWNut * 1.45);
      ctx.lineTo(nutX, neckHalfWNut);
      ctx.closePath();
      ctx.fillStyle = '#05050C';
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 140, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (isBass) {
        // 4 chunky cloverleaf bass tuning keys (4-in-line top edge!)
        for (let p = 0; p < 4; p++) {
          const px = nutX + headLen * (0.24 + p * 0.21);
          const py = -neckHalfWNut * 1.52;
          ctx.beginPath();
          ctx.moveTo(px, py + unit * 0.006);
          ctx.lineTo(px - unit * 0.004, py - unit * 0.015);
          ctx.strokeStyle = '#94A3B8';
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(px - unit * 0.004, py - unit * 0.019, unit * 0.0085, unit * 0.0055, -0.2, 0, Math.PI * 2);
          ctx.fillStyle = '#080812';
          ctx.fill();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      } else {
        // 6 sleek electric guitar tuning keys (3 top + 3 bottom like reference rock guitar!)
        for (let p = 0; p < 3; p++) {
          const px = nutX + headLen * (0.28 + p * 0.24);
          // Top 3
          ctx.beginPath();
          ctx.arc(px, -neckHalfWNut * 1.9, unit * 0.0055, 0, Math.PI * 2);
          ctx.fillStyle = '#080812';
          ctx.fill();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          // Bottom 3
          ctx.beginPath();
          ctx.arc(px, neckHalfWNut * 1.8, unit * 0.0055, 0, Math.PI * 2);
          ctx.fillStyle = '#080812';
          ctx.fill();
          ctx.strokeStyle = 'rgba(248, 175, 132, 0.82)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
      }

      // 8D. DRAW ALL 6 GUITAR STRINGS OR 4 BASS STRINGS WITH LIVE STANDING-WAVE VIBRATION & FRET GLOW!
      for (let s = 0; s < activeSpec.stringCount; s++) {
        const st = snap.strings[s];
        const yBridge = stringIndexToLocalY(s, bodyNeckJointX) * 1.15;
        const yNut = stringIndexToLocalY(s, nutX);
        // Graded realistic gauges: Bass strings thicker than Guitar strings; low strings thicker than high strings
        const gaugeRatio = 1 - s / Math.max(1, activeSpec.stringCount - 1);
        const baseWidth = isBass ? 1.55 + gaugeRatio * 1.55 : 0.85 + gaugeRatio * 1.05;

        const fretX = st.neckPos !== null ? neckPosToLocalX(st.neckPos) : nutX;
        const vibAmp = st.vibration * unit * (isBass ? 0.0085 : 0.006);

        if (st.vibration > 0.04) {
          // Draw passive upper portion above pressed fret
          ctx.beginPath();
          ctx.moveTo(nutX, yNut);
          const yAtFret = yBridge + ((fretX - bridgeX) / (nutX - bridgeX)) * (yNut - yBridge);
          ctx.lineTo(fretX, yAtFret);
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
          ctx.lineWidth = baseWidth;
          ctx.stroke();

          // Draw vibrating glowing active string segment from pressed fret to bridge!
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const segments = 18;
          ctx.beginPath();
          for (let i = 0; i <= segments; i++) {
            const u = i / segments;
            const lx = bridgeX + (fretX - bridgeX) * u;
            const baseY = yBridge + ((lx - bridgeX) / (nutX - bridgeX)) * (yNut - yBridge);
            const standingWave =
              Math.sin(u * Math.PI) *
              Math.sin(phaseSec * (isBass ? 42 : 68) + s * 1.7) *
              vibAmp;
            const ly = baseY + standingWave;
            if (i === 0) ctx.moveTo(lx, ly);
            else ctx.lineTo(lx, ly);
          }

          // Outer neon halo
          ctx.strokeStyle = hexToRgba(st.color, Math.min(0.95, 0.35 + st.vibration * 0.65));
          ctx.lineWidth = baseWidth + 4.2 * st.vibration;
          ctx.stroke();

          // Crisp incandescent core
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.65 + st.vibration * 0.35})`;
          ctx.lineWidth = baseWidth + 0.6;
          ctx.stroke();

          // Glowing fret-press ring right at the fretted position!
          const dotR = unit * (0.007 + st.vibration * 0.006);
          const dg = ctx.createRadialGradient(fretX, yAtFret, 1, fretX, yAtFret, dotR * 2.2);
          dg.addColorStop(0, '#FFFFFF');
          dg.addColorStop(0.4, hexToRgba(st.color, 0.92));
          dg.addColorStop(1, hexToRgba(st.color, 0));
          ctx.fillStyle = dg;
          ctx.beginPath();
          ctx.arc(fretX, yAtFret, dotR * 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          // Crisp resting metallic string line
          ctx.beginPath();
          ctx.moveTo(bridgeX, yBridge);
          ctx.lineTo(nutX, yNut);
          ctx.strokeStyle = isBass ? 'rgba(226, 232, 240, 0.62)' : 'rgba(226, 232, 240, 0.52)';
          ctx.lineWidth = baseWidth;
          ctx.stroke();
        }
      }

      // 8E. Curled Fretting Hand Fingers wrapping over the fretboard right at smoothNeckPos!
      const handFretX = neckPosToLocalX(smoothNeckPosRef.current);
      const handFretY = stringIndexToLocalY(smoothFretStringRef.current, handFretX);
      const handHW = getNeckHalfWidthAtX(handFretX);

      // Thumb peeking naturally over the top edge of the neck
      ctx.beginPath();
      ctx.ellipse(handFretX + unit * 0.008, -handHW - unit * 0.005, unit * 0.007, unit * 0.005, -0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = rimRose;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // 4 fretting fingers arching from lower neck edge onto the active fret zone
      for (let f = 0; f < 4; f++) {
        const fx = handFretX + (f - 1.5) * unit * 0.0115;
        const fingerLen = f === 1 || f === 2 ? handHW * 1.4 : handHW * 1.15;
        const tipY = Math.max(-handHW * 0.85, handFretY - (f === 1 ? unit * 0.003 : 0));
        ctx.beginPath();
        ctx.roundRect(fx - unit * 0.0046, tipY, unit * 0.0092, fingerLen + unit * 0.014, unit * 0.0045);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = f === 1 && smoothEnergyRef.current > 0.2 ? snap.primaryColor : rimRose;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      ctx.restore();

      // 9. DRAW FOREGROUND PICKING / PLUCKING ARM & HAND RIGHT OVER THE BODY & STRINGS!
      drawArticulatedArm(
        leftShoulder,
        pickArmIK.elbow,
        pickArmIK.hand,
        unit * 0.031,
        unit * 0.024,
        unit * 0.016,
        rimWarm
      );

      // Stylized picking / plucking hand silhouette over the strings
      ctx.save();
      ctx.translate(pickArmIK.hand.x, pickArmIK.hand.y);
      ctx.rotate(instAngle + 0.35 + smoothPickSwingRef.current * 0.24);
      ctx.beginPath();
      ctx.ellipse(0, 0, unit * 0.022, unit * 0.015, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = smoothPickSwingRef.current > 0.2 ? snap.primaryColor : rimWarm;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Curled picking/plucking fingers reaching down onto the struck string
      for (let pf = 0; pf < 3; pf++) {
        ctx.beginPath();
        ctx.roundRect(unit * (0.004 + pf * 0.0075), unit * 0.002, unit * 0.0068, unit * 0.018, 3);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = rimWarm;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();

      // 10. UPDATE & DRAW MUSICAL NOTES RADIATING AROUND / ABOVE THE MUSICIAN'S HEAD!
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
          sp.vx *= Math.pow(0.58, simDt);
          sp.vy *= Math.pow(0.65, simDt);
        }
        const alpha = Math.sin((sp.life / sp.maxLife) * Math.PI);
        if (sp.isStar) {
          drawFourPointStar(sp.x, sp.y, sp.size * (0.7 + alpha * 0.65), sp.color, alpha * 0.92);
        } else {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size * 0.6, 0, Math.PI * 2);
          ctx.fillStyle =
            sp.color === '#FFFFFF'
              ? `rgba(255,255,255,${alpha * 0.9})`
              : hexToRgba(sp.color, alpha * 0.85);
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

        // Luminous neon aura halo behind each musical note around the head
        const haloR = nt.size * 1.05;
        const ng = ctx.createRadialGradient(0, 0, 2, 0, 0, haloR);
        ng.addColorStop(0, hexToRgba(nt.color, alpha * 0.78));
        ng.addColorStop(1, hexToRgba(nt.color, 0));
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp glowing musical glyph
        ctx.font = `700 ${Math.round(nt.size)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = hexToRgba(nt.color, alpha * 0.96);
        ctx.strokeText(nt.glyph, 0, 0);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.96})`;
        ctx.fillText(nt.glyph, 0, 0);

        // Crisp pitch name directly beneath the note
        ctx.font = `700 ${Math.max(10, Math.round(nt.size * 0.3))}px "JetBrains Mono", monospace`;
        ctx.fillStyle = hexToRgba(nt.color, alpha * 0.98);
        ctx.fillText(nt.noteName, 0, nt.size * 0.56);

        ctx.restore();
      }
      ctx.restore();

      const handSettling =
        Math.abs(snap.targetFretNeckPos - smoothNeckPosRef.current) > 0.005 ||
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

  const selectedTrack = song?.tracks.find((t) => t.id === selectedTrackId) ?? null;
  const titleLabel = variant === 'bass' ? 'Baixo · 4 Cordas' : 'Guitarra · 6 Cordas';
  const selectLabel = variant === 'bass' ? 'Instrumento no Baixo' : 'Instrumento na Guitarra';

  return (
    <section
      aria-label={`Apresentação visual automática ${spec.label} com ${spec.stringCount} cordas e movimento ergonômico dos braços`}
      data-testid={`string-section-${variant}`}
      data-selected-track={selectedTrack?.id ?? ''}
      data-string-count={spec.stringCount}
      className={
        embedded
          ? 'flex-1 min-h-0 h-full w-full flex flex-col bg-[#060818] relative overflow-hidden'
          : 'flex-1 min-h-0 flex flex-col bg-[#060818] border-t border-[#242934] relative overflow-hidden'
      }
    >
      {/* Top Stage Header Bar: Single-Channel Selector */}
      {!embedded && (
        <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#0B0D14] flex flex-wrap items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Guitar className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
              {titleLabel}
            </span>
            <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
              Mais agudo = mais próximo do corpo · Notas na cabeça · 1 instrumento ativo
            </span>
          </div>

          {/* Dedicated Single-Channel Selector */}
          {song && song.tracks.length > 0 && (
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="string-channel-select"
                className="text-xs text-[#8E98AB] whitespace-nowrap shrink-0"
              >
                {selectLabel}
              </label>
              {selectedTrack && (
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: selectedTrack.color }}
                  aria-hidden="true"
                />
              )}
              <select
                id="string-channel-select"
                aria-label={`Selecionar instrumento único exibido no modelo ${spec.label}`}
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

      {/* Uninterrupted Concert Guitarist / Bassist Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <canvas
          ref={canvasRef}
          data-testid={`string-canvas-${variant}`}
          className="block w-full h-full"
        />

        {!song && !embedded && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#0B0D18]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Visualização {spec.label} ({spec.stringCount} cordas)
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou a música de exemplo e pressione Play para acompanhar o movimento ergonômico dos braços nas {spec.stringCount} cordas e as notas surgindo sobre a cabeça do músico.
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
