import { useEffect, useMemo, useRef } from 'react';
import { Drum, Music2 } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  buildConcertStageBackdrop,
  drawArticulatedArm,
  drawFourPointStar,
  drawTaperedLimb,
  hexToRgba,
} from '../utils/concertStageArt';
import {
  DRUM_KIT_PIECES,
  DRUM_PIECE_MAP,
  buildDrumHitEvents,
  evaluateDrummerRig,
  solveTwoBoneIK,
  type DrumHitEvent,
  type DrumPieceId,
  type DrumPieceSpec,
} from '../utils/drumKitLogic';
import { MultiChannelSelector } from './MultiChannelSelector';

interface DrumKitVisualizerProps {
  song: ParsedMidiSong | null;
  selectedTrackIds: readonly string[];
  onToggleTrack: (trackId: string) => void;
  onSetAllTracks: (selectAll: boolean) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
  embedded?: boolean;
}

interface DrumSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  width: number;
  color: string;
  isStar: boolean;
  life: number;
  maxLife: number;
}

interface DrumRipple {
  x: number;
  y: number;
  startR: number;
  maxR: number;
  color: string;
  noteName: string;
  life: number;
  maxLife: number;
}

interface DrumNoteFloat {
  x: number;
  y: number;
  vx: number;
  vy: number;
  glyph: string;
  color: string;
  size: number;
  rotation: number;
  vr: number;
  life: number;
  maxLife: number;
}

interface PieceAnimState {
  glow: number;
  shake: number;
  lastNote: string;
}

const DRUM_GLYPHS = ['♪', '♫', '♩', '✦'];

export function DrumKitVisualizer({
  song,
  selectedTrackIds,
  onToggleTrack,
  onSetAllTracks,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
  embedded = false,
}: DrumKitVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Precompute multi-channel drum events & per-limb sub-lists
  const eventBundle = useMemo(() => {
    const all = song ? buildDrumHitEvents(song.tracks, selectedTrackIds, transpose) : [];
    const left: DrumHitEvent[] = [];
    const right: DrumHitEvent[] = [];
    const kick: DrumHitEvent[] = [];
    const hihat: DrumHitEvent[] = [];
    for (const ev of all) {
      if (ev.limb === 'left') left.push(ev);
      else if (ev.limb === 'right') right.push(ev);
      if (ev.pieceId === 'kick') kick.push(ev);
      if (ev.pieceId === 'hihat') hihat.push(ev);
    }
    return { all, left, right, kick, hihat };
  }, [song, selectedTrackIds, transpose]);

  // Persistent high-FPS animation state
  const sparksRef = useRef<DrumSpark[]>([]);
  const ripplesRef = useRef<DrumRipple[]>([]);
  const floatingNotesRef = useRef<DrumNoteFloat[]>([]);
  const pieceAnimRef = useRef<Record<DrumPieceId, PieceAnimState>>({
    kick: { glow: 0, shake: 0, lastNote: '' },
    floorTom: { glow: 0, shake: 0, lastNote: '' },
    snare: { glow: 0, shake: 0, lastNote: '' },
    midTom: { glow: 0, shake: 0, lastNote: '' },
    highTom: { glow: 0, shake: 0, lastNote: '' },
    ride: { glow: 0, shake: 0, lastNote: '' },
    crash: { glow: 0, shake: 0, lastNote: '' },
    hihat: { glow: 0, shake: 0, lastNote: '' },
  });
  const triggeredUidsRef = useRef<Set<string>>(new Set());
  const stagePulseRef = useRef<{ energy: number; color: string }>({
    energy: 0,
    color: '#F59E0B',
  });
  const prevSongTimeRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 460,
    dpr: 1,
  });

  const wakeLoopRef = useRef<() => void>(() => {});

  const stateRef = useRef({
    eventBundle,
    currentTime,
    isPlaying,
    getLiveSongTime,
  });

  stateRef.current = {
    eventBundle,
    currentTime,
    isPlaying,
    getLiveSongTime,
  };

  // Reset visual state cleanly when switching song/channel/transpose
  useEffect(() => {
    sparksRef.current = [];
    ripplesRef.current = [];
    floatingNotesRef.current = [];
    triggeredUidsRef.current.clear();
    for (const id of Object.keys(pieceAnimRef.current) as DrumPieceId[]) {
      pieceAnimRef.current[id] = { glow: 0, shake: 0, lastNote: '' };
    }
    stagePulseRef.current = { energy: 0, color: '#F59E0B' };
    prevSongTimeRef.current = stateRef.current.getLiveSongTime();
    wakeLoopRef.current();
  }, [eventBundle]);

  // Wake canvas immediately on play/pause/seek
  useEffect(() => {
    wakeLoopRef.current();
  }, [isPlaying, currentTime]);

  // MOUNT ONCE: Concert-stage silhouette overhead Drum Kit + Articulated Rock Drummer Canvas 2D renderer
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;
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
        backdropCanvas = buildConcertStageBackdrop(width, height, dpr, { mode: 'overhead' });
      }
      sizeRef.current = { width, height, dpr };
    };

    const getStageRect = (width: number, height: number) => {
      // Preserve crisp 16:9.5 overhead kit aspect ratio centered inside the viewport
      const targetAspect = 1.66;
      const padX = Math.max(14, width * 0.035);
      const padY = Math.max(8, height * 0.035);
      const availW = width - padX * 2;
      const availH = height - padY * 2;
      let stageW = availW;
      let stageH = stageW / targetAspect;
      if (stageH > availH) {
        stageH = availH;
        stageW = stageH * targetAspect;
      }
      const ox = (width - stageW) * 0.5;
      const oy = (height - stageH) * 0.5;
      return { ox, oy, stageW, stageH, unit: stageH };
    };

    const spawnHitFx = (
      ev: DrumHitEvent,
      piece: DrumPieceSpec,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number }
    ) => {
      const cx = stage.ox + piece.x * stage.stageW;
      const cy = stage.oy + piece.y * stage.stageH;
      const rad = piece.radius * stage.unit;
      const intensity = 0.78 + ev.velocity * 0.48;

      pieceAnimRef.current[piece.id] = {
        glow: 1.0,
        shake: 1.0,
        lastNote: ev.noteName,
      };

      stagePulseRef.current.energy = Math.min(1, stagePulseRef.current.energy + 0.48 * intensity);
      stagePulseRef.current.color = piece.color;

      ripplesRef.current.push({
        x: cx,
        y: cy,
        startR: rad * 0.52,
        maxR: rad * (1.8 + ev.velocity * 0.55),
        color: piece.color,
        noteName: ev.noteName,
        life: 0,
        maxLife: 0.46,
      });

      const sparkCount = Math.min(18, Math.round(12 * intensity));
      for (let i = 0; i < sparkCount; i++) {
        if (sparksRef.current.length > 220) break;
        const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.42;
        const speed = (105 + Math.random() * 210) * intensity;
        sparksRef.current.push({
          x: cx + Math.cos(angle) * rad * 0.46,
          y: cy + Math.sin(angle) * rad * 0.46,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          len: 6 + Math.random() * 12,
          width: 1.5 + Math.random() * 1.7,
          color: i % 4 === 0 ? '#FFFFFF' : i % 3 === 0 ? '#FDE68A' : piece.color,
          isStar: i % 3 === 0,
          life: 0,
          maxLife: 0.3 + Math.random() * 0.25,
        });
      }

      // Spawn a subtle floating musical glyph on accented strikes (unifying with Guitarra, Baixo & Piano)
      if (floatingNotesRef.current.length < 28 && ev.velocity >= 0.45) {
        const outAngle = Math.atan2(cy - (stage.oy + stage.stageH * 0.52), cx - (stage.ox + stage.stageW * 0.5));
        const speed = stage.unit * (0.14 + Math.random() * 0.12);
        floatingNotesRef.current.push({
          x: cx + Math.cos(outAngle) * rad * 0.65,
          y: cy + Math.sin(outAngle) * rad * 0.65,
          vx: Math.cos(outAngle) * speed + (Math.random() - 0.5) * 18,
          vy: Math.sin(outAngle) * speed - stage.unit * 0.06,
          glyph: DRUM_GLYPHS[Math.floor(Math.random() * DRUM_GLYPHS.length)],
          color: Math.random() < 0.35 ? '#FDE68A' : piece.color,
          size: Math.max(11, stage.unit * (0.044 + ev.velocity * 0.024)),
          rotation: (Math.random() - 0.5) * 0.3,
          vr: (Math.random() - 0.5) * 0.6,
          life: 0,
          maxLife: 0.9 + Math.random() * 0.45,
        });
      }
    };

    const drawDrumRackAndModule = (
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number }
    ) => {
      const pt = (nx: number, ny: number) => ({
        x: stage.ox + nx * stage.stageW,
        y: stage.oy + ny * stage.stageH,
      });

      const backL = pt(0.39, 0.13);
      const backR = pt(0.65, 0.13);
      const sideLeftTop = pt(0.29, 0.34);
      const sideLeftBot = pt(0.18, 0.66);
      const sideRightTop = pt(0.76, 0.38);
      const sideRightBot = pt(0.84, 0.67);
      const legLeft = pt(0.21, 0.78);
      const legRight = pt(0.81, 0.78);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Subtle warm/colored patch cables looping from back bar to pads
      const drawCable = (x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, color: string) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
        ctx.strokeStyle = hexToRgba(color, 0.46);
        ctx.lineWidth = 1.8;
        ctx.stroke();
      };

      const c1a = pt(0.45, 0.13);
      const c1b = pt(0.47, 0.22);
      drawCable(c1a.x, c1a.y, c1a.x + 12, c1a.y - 22, c1b.x, c1b.y, '#F472B6');
      drawCable(c1a.x + 8, c1a.y, c1a.x + 22, c1a.y - 16, c1b.x + 6, c1b.y, '#F59E0B');

      const c2a = pt(0.61, 0.13);
      const c2b = pt(0.65, 0.24);
      drawCable(c2a.x, c2a.y, c2a.x + 16, c2a.y - 18, c2b.x, c2b.y, '#38BDF8');
      drawCable(c2a.x + 10, c2a.y, c2a.x + 24, c2a.y - 14, c2b.x + 8, c2b.y, '#A855F7');

      // Concert-silhouette tubular rack bars (#04040A core + warm golden-amber rim highlight)
      const drawPipe = (a: { x: number; y: number }, b: { x: number; y: number }, w: number) => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.42)';
        ctx.lineWidth = w + 2.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = '#05050D';
        ctx.lineWidth = w;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.18)';
        ctx.lineWidth = Math.max(1, w * 0.22);
        ctx.stroke();
      };

      const pipeW = Math.max(5.5, stage.unit * 0.019);
      drawPipe(backL, backR, pipeW);
      drawPipe(backL, sideLeftTop, pipeW * 0.9);
      drawPipe(sideLeftTop, sideLeftBot, pipeW * 0.9);
      drawPipe(sideLeftBot, legLeft, pipeW * 0.85);
      drawPipe(backR, sideRightTop, pipeW * 0.9);
      drawPipe(sideRightTop, sideRightBot, pipeW * 0.9);
      drawPipe(sideRightBot, legRight, pipeW * 0.85);

      // Joint clamps on the rack
      for (const joint of [backL, backR, sideLeftBot, sideRightBot, legLeft, legRight]) {
        ctx.beginPath();
        ctx.arc(joint.x, joint.y, pipeW * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 175, 132, 0.56)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Sleek silhouetted Drum Brain Module mounted on left rack
      const modPos = pt(0.355, 0.305);
      ctx.save();
      ctx.translate(modPos.x, modPos.y);
      ctx.rotate(-0.46);
      const mw = stage.unit * 0.115;
      const mh = stage.unit * 0.072;
      ctx.fillStyle = '#05050D';
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.62)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-mw * 0.5, -mh * 0.5, mw, mh, 5);
      ctx.fill();
      ctx.stroke();

      // Warm amber/cyan concert LCD + pad buttons
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-mw * 0.14, -mh * 0.3, mw * 0.42, mh * 0.24);
      ctx.fillStyle = 'rgba(244, 114, 182, 0.58)';
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          ctx.fillRect(-mw * 0.38 + c * (mw * 0.19), mh * 0.06 + r * (mh * 0.18), mw * 0.12, mh * 0.1);
        }
      }
      ctx.restore();

      ctx.restore();
    };

    const drawPedals = (
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      kickPress: number,
      hihatPress: number
    ) => {
      const drawSinglePedal = (
        nx: number,
        ny: number,
        angle: number,
        press: number,
        color: string
      ) => {
        const px = stage.ox + nx * stage.stageW;
        const py = stage.oy + ny * stage.stageH;
        const pw = stage.unit * 0.044;
        const ph = stage.unit * 0.135;

        ctx.save();
        ctx.translate(px, py + press * 5);
        ctx.rotate(angle);
        ctx.scale(1, 1 - press * 0.14);

        ctx.fillStyle = '#05050D';
        ctx.strokeStyle = press > 0.08 ? color : 'rgba(248, 175, 132, 0.55)';
        ctx.lineWidth = press > 0.08 ? 2.2 : 1.4;
        ctx.beginPath();
        ctx.roundRect(-pw * 0.5, -ph * 0.5, pw, ph, 5);
        ctx.fill();
        ctx.stroke();

        // Grip ribs on pedal plate
        ctx.strokeStyle = press > 0.08 ? hexToRgba(color, 0.88) : 'rgba(248, 175, 132, 0.32)';
        ctx.lineWidth = 1.3;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(-pw * 0.28, i * (ph * 0.13));
          ctx.lineTo(pw * 0.28, i * (ph * 0.13));
          ctx.stroke();
        }
        ctx.restore();
      };

      // Left Hi-Hat foot pedal & Center Bass Drum kick pedal
      drawSinglePedal(0.335, 0.675, -0.34, hihatPress, DRUM_PIECE_MAP.hihat.color);
      drawSinglePedal(0.525, 0.595, 0, kickPress, DRUM_PIECE_MAP.kick.color);
    };

    const drawKickDrum = (
      piece: DrumPieceSpec,
      anim: PieceAnimState,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      kickPress: number
    ) => {
      const cx = stage.ox + piece.x * stage.stageW;
      const cy = stage.oy + piece.y * stage.stageH - anim.shake * 3.5;
      const barrelW = piece.radius * stage.unit * 1.46;
      const barrelH = piece.radius * stage.unit * 1.68;
      const glow = anim.glow;

      ctx.save();

      // Additive concert aura behind Bumbo when struck
      if (glow > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const aura = ctx.createRadialGradient(cx, cy, barrelW * 0.12, cx, cy, barrelW * 1.3);
        aura.addColorStop(0, hexToRgba(piece.color, glow * 0.8));
        aura.addColorStop(0.5, hexToRgba(piece.color, glow * 0.28));
        aura.addColorStop(1, hexToRgba(piece.color, 0));
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, barrelW * 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Main overhead barrel shell (deep concert silhouette + crisp colored rim + subtle sheen)
      ctx.beginPath();
      ctx.roundRect(cx - barrelW * 0.5, cy - barrelH * 0.5, barrelW, barrelH, barrelW * 0.18);
      if (glow > 0.04) {
        const bodyGrad = ctx.createLinearGradient(cx - barrelW * 0.5, cy, cx + barrelW * 0.5, cy);
        bodyGrad.addColorStop(0, hexToRgba(piece.color, 0.24 + glow * 0.52));
        bodyGrad.addColorStop(0.5, hexToRgba(piece.color, 0.38 + glow * 0.58));
        bodyGrad.addColorStop(1, hexToRgba(piece.color, 0.2 + glow * 0.45));
        ctx.fillStyle = bodyGrad;
      } else {
        const shellGrad = ctx.createLinearGradient(cx - barrelW * 0.5, cy, cx + barrelW * 0.5, cy);
        shellGrad.addColorStop(0, '#04040A');
        shellGrad.addColorStop(0.5, '#0B0A18');
        shellGrad.addColorStop(1, '#04040A');
        ctx.fillStyle = shellGrad;
      }
      ctx.fill();
      ctx.lineWidth = glow > 0.1 ? 3.2 : 2.3;
      ctx.strokeStyle = glow > 0.35 ? '#FFFFFF' : piece.color;
      ctx.stroke();

      // Batter-side elliptical hoop closest to the drummer
      const hoopY = cy + barrelH * 0.37;
      ctx.beginPath();
      ctx.ellipse(cx, hoopY, barrelW * 0.49, barrelH * 0.18, 0, 0, Math.PI * 2);
      ctx.fillStyle = glow > 0.08 ? hexToRgba(piece.color, 0.28 + glow * 0.48) : '#070612';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = glow > 0.2 ? '#FFFFFF' : piece.color;
      ctx.stroke();

      // Inner concentric hoop ring
      ctx.beginPath();
      ctx.ellipse(cx, hoopY, barrelW * 0.36, barrelH * 0.12, 0, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(piece.color, 0.45 + glow * 0.55);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Warm metallic tension rods on barrel sides
      ctx.strokeStyle = glow > 0.2 ? piece.color : 'rgba(248, 175, 132, 0.65)';
      ctx.lineWidth = 1.6;
      for (const side of [-1, 1]) {
        const rx = cx + side * (barrelW * 0.46);
        ctx.beginPath();
        ctx.moveTo(rx, cy - barrelH * 0.34);
        ctx.lineTo(rx, cy + barrelH * 0.28);
        ctx.stroke();
      }

      // Kick beater mallet swinging forward against the batter head when kick hits
      const beaterStartY = hoopY + barrelH * 0.26;
      const beaterTipY = hoopY + (1 - kickPress) * (barrelH * 0.15);
      ctx.beginPath();
      ctx.moveTo(cx, beaterStartY);
      ctx.lineTo(cx, beaterTipY);
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.85)';
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, beaterTipY, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = kickPress > 0.2 ? '#FFFFFF' : piece.color;
      ctx.fill();

      // Crisp label on barrel
      const fontSize = Math.max(8, Math.round(stage.unit * 0.026));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = glow > 0.25 ? '#FFFFFF' : hexToRgba(piece.color, 0.9);
      ctx.fillText(glow > 0.2 && anim.lastNote ? anim.lastNote : piece.shortLabel, cx, cy - barrelH * 0.04);

      ctx.restore();
    };

    const drawDrumPad = (
      piece: DrumPieceSpec,
      anim: PieceAnimState,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number }
    ) => {
      const cx = stage.ox + piece.x * stage.stageW;
      const cy = stage.oy + piece.y * stage.stageH;
      const glow = anim.glow;
      const rad = piece.radius * stage.unit * (1 + anim.shake * 0.055);

      ctx.save();

      // Additive radial glow when struck
      if (glow > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const aura = ctx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad * 1.95);
        aura.addColorStop(0, hexToRgba(piece.color, glow * 0.85));
        aura.addColorStop(0.5, hexToRgba(piece.color, glow * 0.28));
        aura.addColorStop(1, hexToRgba(piece.color, 0));
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 1.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Outer drum rim casing (concert silhouette fill + crisp piece-colored rim outline)
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = glow > 0.06 ? hexToRgba(piece.color, 0.22 + glow * 0.62) : '#05050D';
      ctx.fill();
      ctx.lineWidth = glow > 0.15 ? 3.5 : 2.5;
      ctx.strokeStyle = glow > 0.45 ? '#FFFFFF' : piece.color;
      ctx.stroke();

      // Warm golden-tinted tension lugs around drum rim
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6 + 0.3;
        const lx = cx + Math.cos(a) * (rad + 2.3);
        const ly = cy + Math.sin(a) * (rad + 2.3);
        ctx.beginPath();
        ctx.arc(lx, ly, Math.max(1.8, stage.unit * 0.0055), 0, Math.PI * 2);
        ctx.fillStyle = glow > 0.2 ? piece.color : 'rgba(248, 175, 132, 0.72)';
        ctx.fill();
      }

      // Inner drum head playing surface (dark concert indigo-black with incandescent hit core)
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.84, 0, Math.PI * 2);
      const headGrad = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad * 0.84);
      if (glow > 0.05) {
        headGrad.addColorStop(0, `rgba(255, 255, 255, ${glow * 0.9})`);
        headGrad.addColorStop(0.45, hexToRgba(piece.color, 0.32 + glow * 0.56));
        headGrad.addColorStop(1, '#090817');
      } else {
        headGrad.addColorStop(0, '#100E22');
        headGrad.addColorStop(1, '#05050C');
      }
      ctx.fillStyle = headGrad;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = hexToRgba(piece.color, 0.55 + glow * 0.45);
      ctx.stroke();

      // Subtle rim-lit acoustic ring inside drum head
      const segCount = 6;
      for (let s = 0; s < segCount; s++) {
        const startA = (Math.PI * 2 * s) / segCount + 0.14;
        const endA = startA + (Math.PI * 2) / segCount - 0.28;
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 0.64, startA, endA);
        ctx.strokeStyle =
          glow > 0.15
            ? s % 2 === 0
              ? '#FFFFFF'
              : piece.color
            : hexToRgba(piece.color, 0.36);
        ctx.lineWidth = glow > 0.15 ? 2.4 : 1.35;
        ctx.stroke();
      }

      // Instrument label / struck note name
      const fontSize = Math.max(8, Math.round(stage.unit * 0.025));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = glow > 0.35 ? '#05050D' : hexToRgba(piece.color, 0.92);
      ctx.fillText(glow > 0.2 && anim.lastNote ? anim.lastNote : piece.shortLabel, cx, cy);

      ctx.restore();
    };

    const drawCymbal = (
      piece: DrumPieceSpec,
      anim: PieceAnimState,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number },
      nowMs: number
    ) => {
      const cx = stage.ox + piece.x * stage.stageW;
      const cy = stage.oy + piece.y * stage.stageH;
      const glow = anim.glow;
      const wobble = anim.shake * Math.sin(nowMs * 0.055) * 0.065;
      const rad = piece.radius * stage.unit;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1 + wobble, 1 - wobble * 0.7);

      // Additive concert halo on cymbal crash/ride/hi-hat strike
      if (glow > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const aura = ctx.createRadialGradient(0, 0, rad * 0.1, 0, 0, rad * 1.9);
        aura.addColorStop(0, hexToRgba(piece.color, glow * 0.85));
        aura.addColorStop(0.5, hexToRgba(piece.color, glow * 0.28));
        aura.addColorStop(1, hexToRgba(piece.color, 0));
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Main cymbal disc (deep warm-bronze dark silhouette + crisp colored rim contour)
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      if (glow > 0.05) {
        ctx.fillStyle = hexToRgba(piece.color, 0.18 + glow * 0.5);
      } else {
        const cymGrad = ctx.createRadialGradient(-rad * 0.2, -rad * 0.2, rad * 0.08, 0, 0, rad);
        cymGrad.addColorStop(0, '#181326');
        cymGrad.addColorStop(0.65, '#090814');
        cymGrad.addColorStop(1, '#04040A');
        ctx.fillStyle = cymGrad;
      }
      ctx.fill();
      ctx.lineWidth = glow > 0.15 ? 3.4 : 2.3;
      ctx.strokeStyle = glow > 0.4 ? '#FFFFFF' : piece.color;
      ctx.stroke();

      // Warm stage-light reflective wedge across cymbal surface
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, rad * 0.96, -Math.PI * 0.88, -Math.PI * 0.14);
      ctx.closePath();
      ctx.fillStyle =
        glow > 0.08
          ? hexToRgba(piece.color, 0.14 + glow * 0.34)
          : 'rgba(248, 175, 132, 0.10)';
      ctx.fill();

      // Concentric tonal lathe grooves
      for (const frac of [0.8, 0.62, 0.44]) {
        ctx.beginPath();
        ctx.arc(0, 0, rad * frac, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(piece.color, 0.22 + glow * 0.5);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Cymbal bell & center wingnut
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.23, 0, Math.PI * 2);
      ctx.fillStyle = glow > 0.15 ? '#FFFFFF' : '#0B0917';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = piece.color;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.08, 0, Math.PI * 2);
      ctx.fillStyle = glow > 0.1 ? '#FFFFFF' : '#FDE68A';
      ctx.fill();

      // Short label positioned cleanly below bell
      const fontSize = Math.max(7, Math.round(stage.unit * 0.022));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = glow > 0.25 ? '#FFFFFF' : hexToRgba(piece.color, 0.9);
      ctx.fillText(glow > 0.2 && anim.lastNote ? anim.lastNote : piece.shortLabel, 0, rad * 0.56);

      ctx.restore();
    };

    const drawDrummerAndSticks = (
      rig: ReturnType<typeof evaluateDrummerRig>,
      stage: { ox: number; oy: number; stageW: number; stageH: number; unit: number }
    ) => {
      const toScreen = (nx: number, ny: number) => ({
        x: stage.ox + nx * stage.stageW,
        y: stage.oy + ny * stage.stageH,
      });

      const bodyCenterX = 0.505 + rig.torsoTwist * 0.08;
      const bodyCenterY = 0.815 + rig.headBob * 0.008;
      const centerPx = toScreen(bodyCenterX, bodyCenterY);
      const scale = stage.unit;

      ctx.save();

      // 1. Round drum throne seat beneath drummer (#04040A silhouette + warm amber rim)
      const seat = toScreen(0.505, 0.88);
      ctx.beginPath();
      ctx.ellipse(seat.x, seat.y, scale * 0.088, scale * 0.072, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // 2. Sculpted tapered legs tucked naturally toward Hi-Hat & Kick pedals
      const leftKnee = toScreen(0.432, 0.725 + rig.hihatPedalPress * 0.008);
      const rightKnee = toScreen(0.562, 0.715 + rig.kickPedalPress * 0.01);
      const leftHip = toScreen(0.468, 0.805);
      const rightHip = toScreen(0.542, 0.805);

      drawTaperedLimb(ctx, leftHip, leftKnee, scale * 0.034, scale * 0.025, 'rgba(248, 175, 132, 0.45)');
      drawTaperedLimb(ctx, rightHip, rightKnee, scale * 0.034, scale * 0.025, 'rgba(244, 114, 182, 0.42)');

      // 3. Seamlessly Articulated 2-bone IK Left & Right Arms + Warm Wooden Drumsticks
      const shoulderL = { x: bodyCenterX - 0.078, y: bodyCenterY - 0.006 };
      const shoulderR = { x: bodyCenterX + 0.078, y: bodyCenterY - 0.006 };

      const drawArmAndStick = (
        shoulder: { x: number; y: number },
        stick: ReturnType<typeof evaluateDrummerRig>['leftStick'],
        bendSign: 1 | -1,
        baseRim: string
      ) => {
        const rawShoulderPx = toScreen(shoulder.x, shoulder.y);
        const rawTargetPx = toScreen(stick.tipX, stick.tipY);

        const dxPx = rawTargetPx.x - rawShoulderPx.x;
        const dyPx = rawTargetPx.y - rawShoulderPx.y;
        const totalDistPx = Math.hypot(dxPx, dyPx) || 1;
        const dirX = dxPx / totalDistPx;
        const dirY = dyPx / totalDistPx;

        // Realistic overhead stick length (foreshortens cleanly when lifted back for a strike)
        const stickPxLen = scale * 0.215 * (1 - stick.lift * 0.22);
        const upperArmPx = scale * 0.148;
        const forearmPx = scale * 0.152;
        const maxArmReachPx = (upperArmPx + forearmPx) * 0.96;

        // Slight natural torso/shoulder lean forward when reaching distant Crash/Ride cymbals
        const reachNeedPx = Math.max(0, totalDistPx - stickPxLen);
        const leanPx = Math.max(0, reachNeedPx - maxArmReachPx);
        const sPx = {
          x: rawShoulderPx.x + dirX * leanPx * 0.72,
          y: rawShoulderPx.y + dirY * leanPx * 0.72,
        };

        const handDistPx = Math.max(
          scale * 0.125,
          Math.min(maxArmReachPx, totalDistPx - stickPxLen - leanPx * 0.72)
        );
        const handTargetPx = {
          x: sPx.x + dirX * handDistPx,
          y: sPx.y + dirY * handDistPx + stick.lift * scale * 0.024,
        };

        const ik = solveTwoBoneIK(
          sPx.x,
          sPx.y,
          handTargetPx.x,
          handTargetPx.y,
          upperArmPx,
          forearmPx,
          bendSign
        );

        const ePx = ik.elbow;
        const hPx = ik.hand;

        // Aim drumstick from hand cleanly onto the strike target
        const aimPx = {
          x: rawTargetPx.x - dirX * stick.lift * scale * 0.025,
          y: rawTargetPx.y - stick.lift * scale * 0.032,
        };
        const stDx = aimPx.x - hPx.x;
        const stDy = aimPx.y - hPx.y;
        const stDist = Math.hypot(stDx, stDy) || 1;
        const clampedStickPx = Math.min(stDist, scale * 0.245);
        const tipScreen = {
          x: hPx.x + (stDx / stDist) * clampedStickPx,
          y: hPx.y + (stDy / stDist) * clampedStickPx,
        };

        const armRim = stick.strikeFlash > 0.18 ? hexToRgba(stick.glowColor, 0.92) : baseRim;

        // Unified seamlessly connected 2-bone silhouette arm (identical to Guitarra, Baixo & Piano!)
        drawArticulatedArm(
          ctx,
          sPx,
          ePx,
          hPx,
          scale * 0.031,
          scale * 0.024,
          scale * 0.017,
          armRim
        );

        // Hand gripping the drumstick
        ctx.beginPath();
        ctx.arc(hPx.x, hPx.y, scale * 0.02, 0, Math.PI * 2);
        ctx.fillStyle = '#04040A';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = armRim;
        ctx.stroke();

        // Subtle luminous swing blur trail when stick snaps downward
        if (stick.lift > 0.12 || stick.strikeFlash > 0.1) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          ctx.moveTo(hPx.x, hPx.y);
          ctx.lineTo(tipScreen.x, tipScreen.y);
          ctx.strokeStyle = hexToRgba(stick.glowColor, 0.28 + stick.strikeFlash * 0.55);
          ctx.lineWidth = Math.max(5.5, scale * 0.017);
          ctx.stroke();
          ctx.restore();
        }

        // Tapered warm hickory/golden drumstick ("haste da bateria")
        const buttX = hPx.x - (tipScreen.x - hPx.x) * 0.22;
        const buttY = hPx.y - (tipScreen.y - hPx.y) * 0.22;

        const stickGrad = ctx.createLinearGradient(buttX, buttY, tipScreen.x, tipScreen.y);
        stickGrad.addColorStop(0, '#92400E');
        stickGrad.addColorStop(0.65, '#F59E0B');
        stickGrad.addColorStop(1, '#FEF3C7');

        ctx.beginPath();
        ctx.moveTo(buttX, buttY);
        ctx.lineTo(tipScreen.x, tipScreen.y);
        ctx.strokeStyle = stickGrad;
        ctx.lineWidth = Math.max(3.6, scale * 0.0105 * (1 + stick.lift * 0.18));
        ctx.lineCap = 'round';
        ctx.stroke();

        // Glowing drumstick bead tip
        ctx.beginPath();
        ctx.arc(tipScreen.x, tipScreen.y, Math.max(3.2, scale * 0.0095), 0, Math.PI * 2);
        ctx.fillStyle = stick.strikeFlash > 0.1 ? '#FFFFFF' : '#FDE68A';
        ctx.fill();

        if (stick.strikeFlash > 0.08) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const tipGlow = ctx.createRadialGradient(
            tipScreen.x,
            tipScreen.y,
            1,
            tipScreen.x,
            tipScreen.y,
            24
          );
          tipGlow.addColorStop(0, `rgba(255, 255, 255, ${stick.strikeFlash})`);
          tipGlow.addColorStop(0.45, hexToRgba(stick.glowColor, stick.strikeFlash * 0.72));
          tipGlow.addColorStop(1, hexToRgba(stick.glowColor, 0));
          ctx.fillStyle = tipGlow;
          ctx.beginPath();
          ctx.arc(tipScreen.x, tipScreen.y, 24, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      };

      // Left elbow bends outward to the LEFT (-1); Right elbow bends outward to the RIGHT (+1)
      drawArmAndStick(shoulderL, rig.leftStick, -1, 'rgba(248, 175, 132, 0.80)');
      drawArmAndStick(shoulderR, rig.rightStick, 1, 'rgba(244, 114, 182, 0.78)');

      // 4. Sculpted Rock Drummer Shoulders / Upper Back Silhouette (#04040A + amber-to-rose concert rim)
      ctx.save();
      ctx.translate(centerPx.x, centerPx.y);
      ctx.rotate(rig.torsoTwist * 0.25);

      const torsoRim = ctx.createLinearGradient(-scale * 0.12, 0, scale * 0.12, 0);
      torsoRim.addColorStop(0, 'rgba(248, 175, 132, 0.86)');
      torsoRim.addColorStop(0.55, 'rgba(244, 114, 182, 0.76)');
      torsoRim.addColorStop(1, 'rgba(125, 211, 252, 0.62)');

      ctx.beginPath();
      ctx.moveTo(-scale * 0.115, scale * 0.004);
      ctx.bezierCurveTo(
        -scale * 0.118,
        -scale * 0.048,
        -scale * 0.048,
        -scale * 0.064,
        0,
        -scale * 0.062
      );
      ctx.bezierCurveTo(
        scale * 0.048,
        -scale * 0.064,
        scale * 0.118,
        -scale * 0.048,
        scale * 0.115,
        scale * 0.004
      );
      ctx.bezierCurveTo(
        scale * 0.105,
        scale * 0.056,
        scale * 0.048,
        scale * 0.072,
        0,
        scale * 0.07
      );
      ctx.bezierCurveTo(
        -scale * 0.048,
        scale * 0.072,
        -scale * 0.105,
        scale * 0.056,
        -scale * 0.115,
        scale * 0.004
      );
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = torsoRim;
      ctx.stroke();

      // Subtle collar/jacket shoulder seam accent
      ctx.beginPath();
      ctx.moveTo(-scale * 0.088, -scale * 0.018);
      ctx.quadraticCurveTo(0, -scale * 0.036, scale * 0.088, -scale * 0.018);
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 5. Overhead Concert Drummer Head Silhouette with Swept Rock Hair & Warm Rim Light
      const headY = -scale * 0.032 + rig.headBob * 3.5;
      const headR = scale * 0.058;

      // Subtle studio monitor headphones resting on ears
      ctx.beginPath();
      ctx.ellipse(-headR * 0.98, headY - headR * 0.05, headR * 0.22, headR * 0.32, -0.1, 0, Math.PI * 2);
      ctx.ellipse(headR * 0.98, headY - headR * 0.05, headR * 0.22, headR * 0.32, 0.1, 0, Math.PI * 2);
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Sculpted rock hair silhouette from above (organic swept locks matching Guitarra/Baixo/Piano)
      ctx.beginPath();
      ctx.moveTo(0, headY - headR * 1.12);
      ctx.bezierCurveTo(
        headR * 0.62,
        headY - headR * 1.16,
        headR * 1.12,
        headY - headR * 0.65,
        headR * 1.02,
        headY + headR * 0.1
      );
      ctx.bezierCurveTo(
        headR * 1.1,
        headY + headR * 0.65,
        headR * 0.76,
        headY + headR * 1.15,
        headR * 0.24,
        headY + headR * 1.22
      );
      ctx.quadraticCurveTo(0, headY + headR * 1.32, -headR * 0.26, headY + headR * 1.2);
      ctx.bezierCurveTo(
        -headR * 0.78,
        headY + headR * 1.14,
        -headR * 1.08,
        headY + headR * 0.62,
        -headR * 1.02,
        headY + headR * 0.08
      );
      ctx.bezierCurveTo(
        -headR * 1.1,
        headY - headR * 0.66,
        -headR * 0.6,
        headY - headR * 1.14,
        0,
        headY - headR * 1.12
      );
      ctx.closePath();
      ctx.fillStyle = '#04040A';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.88)';
      ctx.stroke();

      // Subtle parallel swept-back rock hair shine waves (no crossing lines)
      ctx.strokeStyle = 'rgba(248, 175, 132, 0.36)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(-headR * 0.42, headY - headR * 0.55);
      ctx.quadraticCurveTo(-headR * 0.25, headY + headR * 0.05, -headR * 0.16, headY + headR * 0.72);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(248, 175, 132, 0.42)';
      ctx.beginPath();
      ctx.moveTo(0, headY - headR * 0.68);
      ctx.quadraticCurveTo(headR * 0.06, headY + headR * 0.04, 0, headY + headR * 0.8);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(244, 114, 182, 0.32)';
      ctx.beginPath();
      ctx.moveTo(headR * 0.42, headY - headR * 0.52);
      ctx.quadraticCurveTo(headR * 0.28, headY + headR * 0.08, headR * 0.18, headY + headR * 0.72);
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
        eventBundle: bundle,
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
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const stage = getStageRect(width, height);

      // Trigger hit explosions for events inside the active strike window
      const events = bundle.all;
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.time > liveTime + 0.015) break;
        if (ev.time >= liveTime - 0.08 && !triggeredUidsRef.current.has(ev.uid)) {
          triggeredUidsRef.current.add(ev.uid);
          const piece = DRUM_PIECE_MAP[ev.pieceId];
          if (piece) {
            spawnHitFx(ev, piece, stage);
          }
        }
      }

      // Advance particle & glow decay smoothly while playing (freezes vividly on pause)
      const simDt = playing ? dt : 0;
      if (simDt > 0) {
        for (const id of Object.keys(pieceAnimRef.current) as DrumPieceId[]) {
          const st = pieceAnimRef.current[id];
          st.glow = Math.max(0, st.glow - simDt * 2.5);
          st.shake = Math.max(0, st.shake - simDt * 6.2);
        }
        stagePulseRef.current.energy = Math.max(0, stagePulseRef.current.energy - simDt * 2.1);

        for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
          const r = ripplesRef.current[i];
          r.life += simDt;
          if (r.life >= r.maxLife) ripplesRef.current.splice(i, 1);
        }

        for (let i = sparksRef.current.length - 1; i >= 0; i--) {
          const sp = sparksRef.current[i];
          sp.life += simDt;
          if (sp.life >= sp.maxLife) {
            sparksRef.current.splice(i, 1);
          } else {
            sp.x += sp.vx * simDt;
            sp.y += sp.vy * simDt;
            const drag = Math.pow(0.14, simDt);
            sp.vx *= drag;
            sp.vy *= drag;
          }
        }

        for (let i = floatingNotesRef.current.length - 1; i >= 0; i--) {
          const fn = floatingNotesRef.current[i];
          fn.life += simDt;
          if (fn.life >= fn.maxLife) {
            floatingNotesRef.current.splice(i, 1);
          } else {
            fn.x += fn.vx * simDt;
            fn.y += fn.vy * simDt;
            fn.rotation += fn.vr * simDt;
          }
        }
      }

      // Evaluate full drummer IK & pedal animation
      const rig = evaluateDrummerRig(
        bundle.left,
        bundle.right,
        bundle.kick,
        bundle.hihat,
        liveTime
      );

      // 1. CACHED CONCERT STAGE BACKDROP (golden-amber / rose-magenta / cyan sunburst + bokeh)
      if (backdropCanvas) {
        ctx.drawImage(backdropCanvas, 0, 0, width, height);
      } else {
        ctx.fillStyle = '#09091E';
        ctx.fillRect(0, 0, width, height);
      }

      // 2. LIVE CONCERT ENERGY BLOOM BEHIND KIT ON DRUM STRIKES
      if (stagePulseRef.current.energy > 0.02) {
        const pulse = stagePulseRef.current.energy;
        const cx = width * 0.5;
        const cy = height * 0.48;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const bloom = ctx.createRadialGradient(cx, cy, 8, cx, cy, stage.unit * 0.72);
        bloom.addColorStop(0, hexToRgba(stagePulseRef.current.color, pulse * 0.26));
        bloom.addColorStop(0.55, `rgba(251, 191, 36, ${pulse * 0.14})`);
        bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bloom;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      // 3. OVERHEAD TUBULAR RACK, PATCH CABLES & DRUM MODULE (concert silhouette style)
      drawDrumRackAndModule(stage);

      // 4. FOOT PEDALS (Hi-Hat left, Kick center)
      drawPedals(stage, rig.kickPedalPress, rig.hihatPedalPress);

      // 5. TOP-DOWN DRUM KIT PIECES (Kick -> Toms/Snare -> Cymbals layered cleanly)
      drawKickDrum(DRUM_PIECE_MAP.kick, pieceAnimRef.current.kick, stage, rig.kickPedalPress);

      for (const id of ['highTom', 'midTom', 'snare', 'floorTom'] as DrumPieceId[]) {
        drawDrumPad(DRUM_PIECE_MAP[id], pieceAnimRef.current[id], stage);
      }

      for (const id of ['hihat', 'crash', 'ride'] as DrumPieceId[]) {
        drawCymbal(DRUM_PIECE_MAP[id], pieceAnimRef.current[id], stage, nowMs);
      }

      // 6. EXPANDING LUMINOUS SHOCKWAVE RIPPLES + CONCERT STAR SPARKS ON HIT
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const r of ripplesRef.current) {
        const p = r.life / r.maxLife;
        const eased = 1 - Math.pow(1 - p, 3);
        const curR = r.startR + (r.maxR - r.startR) * eased;
        const alpha = (1 - p) * 0.92;

        ctx.beginPath();
        ctx.arc(r.x, r.y, curR, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(r.color, alpha);
        ctx.lineWidth = Math.max(1.2, 3.2 * (1 - p));
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(r.x, r.y, curR * 0.78, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.65})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.lineCap = 'round';
      for (const sp of sparksRef.current) {
        const alpha = 1 - sp.life / sp.maxLife;
        if (sp.isStar) {
          drawFourPointStar(ctx, sp.x, sp.y, Math.max(3, sp.len * 0.45 * alpha), sp.color, alpha);
        } else {
          const speed = Math.hypot(sp.vx, sp.vy) || 1;
          const dx = (sp.vx / speed) * sp.len * alpha;
          const dy = (sp.vy / speed) * sp.len * alpha;

          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sp.x - dx, sp.y - dy);
          ctx.strokeStyle =
            sp.color === '#FFFFFF'
              ? `rgba(255, 255, 255, ${alpha})`
              : hexToRgba(sp.color, alpha);
          ctx.lineWidth = Math.max(1, sp.width * alpha);
          ctx.stroke();
        }
      }
      ctx.restore();

      // 7. FLOATING LUMINOUS MUSICAL GLYPHS RADIATING FROM STRONG STRIKES
      for (const fn of floatingNotesRef.current) {
        const p = fn.life / fn.maxLife;
        const alpha = p < 0.16 ? p / 0.16 : Math.max(0, 1 - (p - 0.16) / 0.84);
        ctx.save();
        ctx.translate(fn.x, fn.y);
        ctx.rotate(fn.rotation);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(fn.size)}px "Inter", system-ui, sans-serif`;
        ctx.shadowColor = fn.color;
        ctx.shadowBlur = 12;
        ctx.fillStyle = hexToRgba(fn.color, alpha * 0.95);
        ctx.fillText(fn.glyph, 0, 0);
        ctx.restore();
      }

      // 8. OVERHEAD CONCERT SILHOUETTE DRUMMER & ANIMATED DRUMSTICKS
      drawDrummerAndSticks(rig, stage);

      if (playing) {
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
      aria-label="Apresentação visual automática Toque de Bateria em vista superior"
      data-testid="drum-kit-section"
      data-piece-count={DRUM_KIT_PIECES.length}
      data-selected-tracks={selectedTrackIds.join(',')}
      className={
        embedded
          ? 'flex-1 min-h-0 h-full w-full flex flex-col bg-[#060818] relative overflow-hidden'
          : 'flex-1 min-h-0 flex flex-col bg-[#060818] border-t border-[#242934] relative overflow-hidden'
      }
    >
      {/* Top Stage Header Bar: Multi-Channel Selector */}
      {!embedded && (
        <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#0B0D12] flex flex-wrap items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Drum className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
              Toque de Bateria
            </span>
            <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
              Vista superior · Maior = mais grave · {selectedTrackIds.length}{' '}
              {selectedTrackIds.length === 1 ? 'canal ativo' : 'canais ativos'}
            </span>
          </div>

          {song && song.tracks.length > 0 && (
            <MultiChannelSelector
              id="drum-channel-select"
              label="Canais na Bateria"
              ariaLabel="Selecionar um ou mais canais exibidos no Toque de Bateria"
              tracks={song.tracks}
              selectedTrackIds={selectedTrackIds}
              onToggleTrack={onToggleTrack}
              onSetAllTracks={onSetAllTracks}
            />
          )}
        </div>
      )}

      {/* Concert-Stage Overhead Drum Kit Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full bg-[#060818]">
        <canvas
          ref={canvasRef}
          data-testid="drum-kit-canvas"
          className="block w-full h-full"
        />

        {!song && !embedded && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#0A0C12]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Simulação visual Toque de Bateria em vista superior
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou a música de exemplo e pressione Play para acompanhar as baquetas e pedais tocando cada peça da bateria em tempo real.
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
