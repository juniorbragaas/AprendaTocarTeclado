import { useEffect, useRef } from 'react';
import { Music2, Sparkles } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  HIGHWAY_NOTE_LANES,
  collectSingleChannelHighwayNotes,
  computeHighwayGeometry,
  computeLookaheadSeconds,
  projectHighwayPoint,
} from '../utils/highwayProjection';

interface HighwayVisualizerProps {
  song: ParsedMidiSong | null;
  selectedTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

interface ShockwaveBurst {
  x: number;
  y: number;
  color: string;
  radius: number;
  maxRadius: number;
  alpha: number;
  life: number;
  maxLife: number;
  noteLabel: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const LANE_COUNT = HIGHWAY_NOTE_LANES.length;

export function HighwayVisualizer({
  song,
  selectedTrackId,
  onSelectTrack,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
}: HighwayVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Persistent animation state (never wiped on React re-renders)
  const particlesRef = useRef<SparkParticle[]>([]);
  const burstsRef = useRef<ShockwaveBurst[]>([]);
  const laneGlowRef = useRef<number[]>(new Array(LANE_COUNT).fill(0));
  const receptorPulseRef = useRef<number[]>(new Array(LANE_COUNT).fill(0));
  const triggeredUidsRef = useRef<Set<string>>(new Set());
  const prevSongTimeRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 420,
    dpr: 1,
  });

  // Trigger a redraw from prop-change effects without tearing down the canvas or rAF loop
  const wakeLoopRef = useRef<() => void>(() => {});

  // Always-fresh props ref read inside the uninterrupted native-refresh-rate rAF loop
  const stateRef = useRef({
    song,
    selectedTrackId,
    currentTime,
    isPlaying,
    transpose,
    getLiveSongTime,
  });

  stateRef.current = {
    song,
    selectedTrackId,
    currentTime,
    isPlaying,
    transpose,
    getLiveSongTime,
  };

  // Reset visual effects only when changing song or switching the displayed single channel
  useEffect(() => {
    triggeredUidsRef.current.clear();
    particlesRef.current = [];
    burstsRef.current = [];
    laneGlowRef.current.fill(0);
    receptorPulseRef.current.fill(0);
    prevSongTimeRef.current = stateRef.current.getLiveSongTime();
    wakeLoopRef.current();
  }, [song, selectedTrackId]);

  // Wake canvas for an immediate crisp frame when scrubbing, pausing/playing, or transposing
  useEffect(() => {
    wakeLoopRef.current();
  }, [isPlaying, currentTime, transpose]);

  // MOUNT ONCE: uninterrupted native refresh-rate (60fps / 120fps) Canvas 2D renderer — ZERO flicker!
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;

    const syncCanvasDimensions = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.floor(width * dpr);
      const pixelH = Math.floor(height * dpr);

      // Only touch canvas.width/height when pixel size genuinely changes (avoids wiping buffer!)
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      sizeRef.current = { width, height, dpr };
    };

    const spawnExplosion = (
      x: number,
      y: number,
      color: string,
      noteLabel: string,
      velocity: number
    ) => {
      const intensity = 0.78 + velocity * 0.45;
      burstsRef.current.push({
        x,
        y,
        color,
        radius: 10,
        maxRadius: 58 * intensity,
        alpha: 0.96,
        life: 0,
        maxLife: 0.44,
        noteLabel,
      });

      const count = Math.round(18 * intensity);
      for (let i = 0; i < count; i++) {
        const angle =
          -Math.PI * 0.08 - Math.random() * Math.PI * 0.84 + (Math.random() - 0.5) * 0.25;
        const speed = (120 + Math.random() * 250) * intensity;
        particlesRef.current.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + (Math.random() - 0.5) * 5,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          radius: 1.6 + Math.random() * 2.6,
          color: i % 4 === 0 ? '#FFFFFF' : color,
          alpha: 1,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.36,
        });
      }
    };

    const spawnSustainEmber = (x: number, y: number, color: string) => {
      if (particlesRef.current.length > 240) return;
      particlesRef.current.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 2,
        vx: (Math.random() - 0.5) * 75,
        vy: -(90 + Math.random() * 120),
        radius: 1.4 + Math.random() * 2.0,
        color: Math.random() < 0.25 ? '#FFFFFF' : color,
        alpha: 0.92,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.2,
      });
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
        song: activeSong,
        selectedTrackId: trackId,
        currentTime: propTime,
        isPlaying: playing,
        transpose: activeTranspose,
        getLiveSongTime: readLiveTime,
      } = stateRef.current;

      const liveTime = playing ? readLiveTime() : propTime;

      // Clear triggered cache if user sought backward or jumped forward cleanly
      if (
        liveTime < prevSongTimeRef.current - 0.05 ||
        liveTime > prevSongTimeRef.current + 0.55
      ) {
        triggeredUidsRef.current.clear();
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const geom = computeHighwayGeometry(width, height);
      const baseBpm = activeSong?.baseBpm ?? 120;
      const lookahead = computeLookaheadSeconds(baseBpm);

      const notes = activeSong
        ? collectSingleChannelHighwayNotes(
            activeSong.tracks,
            trackId,
            liveTime,
            activeTranspose,
            lookahead,
            HIGHWAY_NOTE_LANES
          )
        : [];

      // Trigger explosions, lane illumination, pulsation & sustain embers
      const activeLaneMask = new Array<boolean>(LANE_COUNT).fill(false);

      for (const note of notes) {
        if (note.isActiveNow) {
          activeLaneMask[note.laneIndex] = true;
          laneGlowRef.current[note.laneIndex] = Math.max(
            laneGlowRef.current[note.laneIndex],
            0.84
          );
          receptorPulseRef.current[note.laneIndex] = Math.max(
            receptorPulseRef.current[note.laneIndex],
            0.75
          );

          const hitPt = projectHighwayPoint(note.laneIndex + 0.5, LANE_COUNT, 0, width, height);

          if (!triggeredUidsRef.current.has(note.uid)) {
            triggeredUidsRef.current.add(note.uid);
            laneGlowRef.current[note.laneIndex] = 1.0;
            receptorPulseRef.current[note.laneIndex] = 1.0;
            spawnExplosion(hitPt.x, hitPt.y, note.color, note.noteName, note.velocity);
          } else if (playing && Math.random() < Math.min(0.65, dt * 24)) {
            spawnSustainEmber(hitPt.x, hitPt.y, note.color);
          }
        }
      }

      // Smooth frame-rate-independent decay
      for (let i = 0; i < LANE_COUNT; i++) {
        if (!activeLaneMask[i]) {
          laneGlowRef.current[i] = Math.max(0, laneGlowRef.current[i] - dt * 2.9);
          receptorPulseRef.current[i] = Math.max(0, receptorPulseRef.current[i] - dt * 4.4);
        }
      }

      for (let i = burstsRef.current.length - 1; i >= 0; i--) {
        const b = burstsRef.current[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          burstsRef.current.splice(i, 1);
        } else {
          const p = b.life / b.maxLife;
          b.radius = 12 + (b.maxRadius - 12) * (1 - Math.pow(1 - p, 3));
          b.alpha = (1 - p) * 0.96;
        }
      }

      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const pt = particlesRef.current[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          particlesRef.current.splice(i, 1);
        } else {
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vy += 320 * dt;
          const drag = Math.pow(0.22, dt);
          pt.vx *= drag;
          pt.alpha = 1 - pt.life / pt.maxLife;
        }
      }

      const totalEnergy = Math.min(
        1,
        laneGlowRef.current.reduce((acc, v) => acc + v, 0) / 3.0
      );

      // 1. OPAQUE STAGE BACKDROP (zero alpha smear)
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#07090E');
      bgGrad.addColorStop(0.38, '#0C1018');
      bgGrad.addColorStop(1, '#080A0F');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Ambient horizon glow pulsing with lane energy
      const auraRadius = Math.max(width * 0.44, 320);
      const auraGrad = ctx.createRadialGradient(
        geom.centerX,
        geom.horizonY + 12,
        12,
        geom.centerX,
        geom.horizonY + 24,
        auraRadius
      );
      auraGrad.addColorStop(0, `rgba(245, 158, 11, ${0.11 + totalEnergy * 0.18})`);
      auraGrad.addColorStop(0.45, `rgba(56, 189, 248, ${0.06 + totalEnergy * 0.08})`);
      auraGrad.addColorStop(1, 'rgba(7, 9, 14, 0)');
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. 3D PERSPECTIVE HIGHWAY DECK
      const farLeft = projectHighwayPoint(0, LANE_COUNT, 1.0, width, height);
      const farRight = projectHighwayPoint(LANE_COUNT, LANE_COUNT, 1.0, width, height);
      const nearLeft = projectHighwayPoint(0, LANE_COUNT, -0.14, width, height);
      const nearRight = projectHighwayPoint(LANE_COUNT, LANE_COUNT, -0.14, width, height);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(farLeft.x, farLeft.y);
      ctx.lineTo(farRight.x, farRight.y);
      ctx.lineTo(nearRight.x, nearRight.y);
      ctx.lineTo(nearLeft.x, nearLeft.y);
      ctx.closePath();

      const deckGrad = ctx.createLinearGradient(0, farLeft.y, 0, nearLeft.y);
      deckGrad.addColorStop(0, '#0D1119');
      deckGrad.addColorStop(0.28, '#121824');
      deckGrad.addColorStop(1, '#0E121C');
      ctx.fillStyle = deckGrad;
      ctx.fill();
      ctx.clip();

      // 3. 7 COLORED VERTICAL LANES + ILLUMINATED LIGHT BEAMS
      for (let i = 0; i < LANE_COUNT; i++) {
        const lane = HIGHWAY_NOTE_LANES[i];
        const fl = projectHighwayPoint(i, LANE_COUNT, 1.0, width, height);
        const fr = projectHighwayPoint(i + 1, LANE_COUNT, 1.0, width, height);
        const nl = projectHighwayPoint(i, LANE_COUNT, -0.14, width, height);
        const nr = projectHighwayPoint(i + 1, LANE_COUNT, -0.14, width, height);

        const glow = laneGlowRef.current[i];

        const laneTint = ctx.createLinearGradient(0, fl.y, 0, nl.y);
        laneTint.addColorStop(0, hexToRgba(lane.color, 0.02));
        laneTint.addColorStop(0.6, hexToRgba(lane.color, 0.06 + glow * 0.14));
        laneTint.addColorStop(1, hexToRgba(lane.color, 0.12 + glow * 0.34));

        ctx.beginPath();
        ctx.moveTo(fl.x, fl.y);
        ctx.lineTo(fr.x, fr.y);
        ctx.lineTo(nr.x, nr.y);
        ctx.lineTo(nl.x, nl.y);
        ctx.closePath();
        ctx.fillStyle = laneTint;
        ctx.fill();

        if (glow > 0.02) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const beamGrad = ctx.createLinearGradient(0, geom.hitLineY, 0, geom.horizonY);
          beamGrad.addColorStop(0, hexToRgba(lane.color, glow * 0.46));
          beamGrad.addColorStop(0.45, hexToRgba(lane.color, glow * 0.16));
          beamGrad.addColorStop(1, hexToRgba(lane.color, 0));
          ctx.fillStyle = beamGrad;
          ctx.fill();
          ctx.restore();
        }
      }

      // 4. BPM-SYNCED BEAT & MEASURE GRID LINES
      const beatSec = 60 / baseBpm;
      const beatsPerBar = activeSong?.timeSignature?.[0] ?? 4;
      const firstBeatIndex = Math.max(0, Math.floor(liveTime / beatSec));
      const lastBeatIndex = Math.ceil((liveTime + lookahead) / beatSec);

      for (let beatIdx = firstBeatIndex; beatIdx <= lastBeatIndex; beatIdx++) {
        const beatTime = beatIdx * beatSec;
        const t = (beatTime - liveTime) / lookahead;
        if (t < -0.12 || t > 1.0) continue;

        const isMeasure = beatIdx % beatsPerBar === 0;
        const leftPt = projectHighwayPoint(0, LANE_COUNT, t, width, height);
        const rightPt = projectHighwayPoint(LANE_COUNT, LANE_COUNT, t, width, height);
        const horizonFade = Math.min(1, (1 - t) * 3.5);

        ctx.beginPath();
        ctx.moveTo(leftPt.x, leftPt.y);
        ctx.lineTo(rightPt.x, rightPt.y);
        ctx.strokeStyle = isMeasure
          ? `rgba(226, 232, 240, ${0.28 * horizonFade})`
          : `rgba(148, 163, 184, ${0.12 * horizonFade})`;
        ctx.lineWidth = isMeasure
          ? Math.max(1, 2.2 * leftPt.scale)
          : Math.max(0.75, 1.1 * leftPt.scale);
        ctx.stroke();
      }

      // 5. CONVERGING LANE DIVIDERS
      for (let i = 1; i < LANE_COUNT; i++) {
        const topPt = projectHighwayPoint(i, LANE_COUNT, 1.0, width, height);
        const botPt = projectHighwayPoint(i, LANE_COUNT, -0.14, width, height);
        const divGrad = ctx.createLinearGradient(0, topPt.y, 0, botPt.y);
        divGrad.addColorStop(0, 'rgba(148, 163, 184, 0.06)');
        divGrad.addColorStop(0.5, 'rgba(148, 163, 184, 0.22)');
        divGrad.addColorStop(1, 'rgba(148, 163, 184, 0.34)');

        ctx.beginPath();
        ctx.moveTo(topPt.x, topPt.y);
        ctx.lineTo(botPt.x, botPt.y);
        ctx.strokeStyle = divGrad;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      ctx.restore();

      // 6. METALLIC 3D OUTER SIDE RAILS
      for (const edge of [0, LANE_COUNT]) {
        const topPt = projectHighwayPoint(edge, LANE_COUNT, 1.0, width, height);
        const botPt = projectHighwayPoint(edge, LANE_COUNT, -0.14, width, height);
        const railGrad = ctx.createLinearGradient(0, topPt.y, 0, botPt.y);
        railGrad.addColorStop(0, 'rgba(148, 163, 184, 0.10)');
        railGrad.addColorStop(0.45, 'rgba(203, 213, 225, 0.48)');
        railGrad.addColorStop(1, `rgba(245, 158, 11, ${0.48 + totalEnergy * 0.45})`);

        ctx.beginPath();
        ctx.moveTo(topPt.x, topPt.y);
        ctx.lineTo(botPt.x, botPt.y);
        ctx.strokeStyle = railGrad;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // 7. BOTTOM EXECUTION REFERENCE LINE & LANE RECEPTORS
      const hitLeft = projectHighwayPoint(0, LANE_COUNT, 0, width, height);
      const hitRight = projectHighwayPoint(LANE_COUNT, LANE_COUNT, 0, width, height);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const lineGlow = ctx.createLinearGradient(hitLeft.x, geom.hitLineY, hitRight.x, geom.hitLineY);
      lineGlow.addColorStop(0, 'rgba(245, 158, 11, 0.18)');
      lineGlow.addColorStop(0.5, `rgba(255, 255, 255, ${0.34 + totalEnergy * 0.32})`);
      lineGlow.addColorStop(1, 'rgba(245, 158, 11, 0.18)');
      ctx.beginPath();
      ctx.moveTo(hitLeft.x - 10, geom.hitLineY);
      ctx.lineTo(hitRight.x + 10, geom.hitLineY);
      ctx.strokeStyle = lineGlow;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(hitLeft.x - 6, geom.hitLineY);
      ctx.lineTo(hitRight.x + 6, geom.hitLineY);
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.88)';
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 0; i < LANE_COUNT; i++) {
        const lane = HIGHWAY_NOTE_LANES[i];
        const pt = projectHighwayPoint(i + 0.5, LANE_COUNT, 0, width, height);
        const pulse = receptorPulseRef.current[i];
        const glow = laneGlowRef.current[i];
        const rx = pt.laneWidth * (0.34 + pulse * 0.06);
        const ry = Math.max(9, rx * 0.38);

        if (glow > 0.03) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const rg = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, rx * 1.65);
          rg.addColorStop(0, hexToRgba(lane.color, glow * 0.85));
          rg.addColorStop(0.55, hexToRgba(lane.color, glow * 0.25));
          rg.addColorStop(1, hexToRgba(lane.color, 0));
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, rx * 1.65, ry * 2.1, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle =
          glow > 0.1 ? hexToRgba(lane.color, 0.35 + glow * 0.55) : 'rgba(13, 17, 24, 0.94)';
        ctx.fill();
        ctx.lineWidth = 2.2 + pulse * 1.4;
        ctx.strokeStyle = glow > 0.3 ? '#FFFFFF' : lane.color;
        ctx.stroke();

        if (glow > 0.15) {
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, rx * 0.52, ry * 0.52, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${glow * 0.88})`;
          ctx.fill();
        }

        const labelY = geom.hitLineY + ry + 17;
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = glow > 0.2 ? '#FFFFFF' : lane.color;
        ctx.fillText(lane.label, pt.x, labelY);

        ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = glow > 0.2 ? '#E2E8F0' : '#7C869B';
        ctx.fillText(lane.sublabel, pt.x, labelY + 14);
      }

      // 8. SIMULTANEOUS CHORD CONNECTOR FILAMENTS
      const timeBuckets = new Map<number, typeof notes>();
      for (const n of notes) {
        if (n.headT < 0 || n.headT > 0.96) continue;
        const bucketKey = Math.round(n.startTime * 50);
        const bucket = timeBuckets.get(bucketKey);
        if (bucket) bucket.push(n);
        else timeBuckets.set(bucketKey, [n]);
      }

      for (const group of timeBuckets.values()) {
        if (group.length < 2) continue;
        let minLane = group[0].laneIndex;
        let maxLane = group[0].laneIndex;
        for (const item of group) {
          if (item.laneIndex < minLane) minLane = item.laneIndex;
          if (item.laneIndex > maxLane) maxLane = item.laneIndex;
        }
        if (minLane === maxLane) continue;

        const t = group[0].headT;
        const p1 = projectHighwayPoint(minLane + 0.5, LANE_COUNT, t, width, height);
        const p2 = projectHighwayPoint(maxLane + 0.5, LANE_COUNT, t, width, height);
        const fade = Math.min(1, (1 - t) * 4);

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.28 * fade})`;
        ctx.lineWidth = Math.max(1, 2.4 * p1.scale);
        ctx.stroke();
      }

      // 9. DESCENDING 3D NOTES + SUSTAIN BEAMS
      for (const note of notes) {
        const clampedHeadT = Math.max(0, Math.min(1.0, note.headT));
        const clampedTailT = Math.max(0, Math.min(1.0, note.tailT));
        const durationSec = note.endTime - note.startTime;

        if (durationSec > 0.18 && clampedTailT > clampedHeadT + 0.012) {
          const headPt = projectHighwayPoint(
            note.laneIndex + 0.5,
            LANE_COUNT,
            clampedHeadT,
            width,
            height
          );
          const tailPt = projectHighwayPoint(
            note.laneIndex + 0.5,
            LANE_COUNT,
            clampedTailT,
            width,
            height
          );
          const headHalfW = Math.max(3, headPt.laneWidth * 0.13);
          const tailHalfW = Math.max(1.5, tailPt.laneWidth * 0.1);

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          ctx.moveTo(tailPt.x - tailHalfW * 1.45, tailPt.y);
          ctx.lineTo(tailPt.x + tailHalfW * 1.45, tailPt.y);
          ctx.lineTo(headPt.x + headHalfW * 1.45, headPt.y);
          ctx.lineTo(headPt.x - headHalfW * 1.45, headPt.y);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(note.color, note.isActiveNow ? 0.52 : 0.28);
          ctx.fill();
          ctx.restore();

          ctx.beginPath();
          ctx.moveTo(tailPt.x - tailHalfW * 0.55, tailPt.y);
          ctx.lineTo(tailPt.x + tailHalfW * 0.55, tailPt.y);
          ctx.lineTo(headPt.x + headHalfW * 0.55, headPt.y);
          ctx.lineTo(headPt.x - headHalfW * 0.55, headPt.y);
          ctx.closePath();
          ctx.fillStyle = note.isActiveNow
            ? 'rgba(255, 255, 255, 0.88)'
            : hexToRgba(note.color, 0.82);
          ctx.fill();
        }

        if (note.headT >= -0.025 && note.headT <= 1.0) {
          const pt = projectHighwayPoint(
            note.laneIndex + 0.5,
            LANE_COUNT,
            Math.max(0, note.headT),
            width,
            height
          );
          const horizonFade = Math.min(1, (1.0 - note.headT) * 5.0);
          const rx = Math.max(6, pt.laneWidth * 0.34);
          const ry = Math.max(3.5, rx * 0.42);
          const thickness = Math.max(2, 6 * pt.scale);

          ctx.save();
          ctx.globalAlpha = horizonFade;

          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y + thickness * 0.9, rx * 1.05, ry * 0.95, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.fill();

          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y + thickness * 0.45, rx, ry, 0, 0, Math.PI * 2);
          ctx.fillStyle = '#0B0E14';
          ctx.fill();

          const gemGrad = ctx.createRadialGradient(
            pt.x,
            pt.y - ry * 0.35,
            rx * 0.08,
            pt.x,
            pt.y,
            rx * 1.05
          );
          gemGrad.addColorStop(0, '#FFFFFF');
          gemGrad.addColorStop(0.28, note.color);
          gemGrad.addColorStop(1, hexToRgba(note.color, 0.92));

          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
          ctx.fillStyle = gemGrad;
          ctx.fill();
          ctx.lineWidth = Math.max(1, 1.8 * pt.scale);
          ctx.strokeStyle = note.isSharp ? '#FFFFFF' : 'rgba(255, 255, 255, 0.72)';
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y - ry * 0.06, rx * 0.62, ry * 0.54, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(10, 12, 18, 0.35)';
          ctx.fill();

          if (pt.scale > 0.54) {
            const fontSize = Math.max(9, Math.round(11 * pt.scale));
            ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(note.noteName, pt.x, pt.y - 0.5);
          }

          ctx.restore();
        }
      }

      // 10. LUMINOUS EXPLOSIONS & SHOCKWAVES
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const b of burstsRef.current) {
        const flashGrad = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, b.radius * 1.28);
        flashGrad.addColorStop(0, `rgba(255, 255, 255, ${b.alpha * 0.95})`);
        flashGrad.addColorStop(0.32, hexToRgba(b.color, b.alpha * 0.75));
        flashGrad.addColorStop(1, hexToRgba(b.color, 0));
        ctx.fillStyle = flashGrad;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.radius * 1.28, b.radius * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.radius, b.radius * 0.42, 0, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(b.color, b.alpha);
        ctx.lineWidth = 2.6 * b.alpha + 0.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.radius * 0.68, b.radius * 0.28, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${b.alpha * 0.78})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // 11. GLOWING SPARK PARTICLES
      for (const pt of particlesRef.current) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.fillStyle =
          pt.color === '#FFFFFF'
            ? `rgba(255, 255, 255, ${pt.alpha})`
            : hexToRgba(pt.color, pt.alpha);
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - pt.vx * 0.024, pt.y - pt.vy * 0.024);
        ctx.strokeStyle = hexToRgba(
          pt.color === '#FFFFFF' ? '#FDE68A' : pt.color,
          pt.alpha * 0.72
        );
        ctx.lineWidth = pt.radius * 0.85;
        ctx.stroke();
      }
      ctx.restore();

      // Floating impact note labels
      for (const b of burstsRef.current) {
        const rise = (b.life / b.maxLife) * 34;
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, b.alpha * 1.15)})`;
        ctx.fillText(b.noteLabel, b.x, b.y - 18 - rise);
      }

      const hasLiveFx =
        burstsRef.current.length > 0 ||
        particlesRef.current.length > 0 ||
        laneGlowRef.current.some((g) => g > 0.01);

      if (playing || hasLiveFx) {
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
      aria-label="Apresentação visual automática em pista 3D"
      data-testid="highway-section"
      data-lane-count={LANE_COUNT}
      data-selected-track={selectedTrack?.id ?? ''}
      className="flex-1 min-h-0 flex flex-col bg-[#080A0F] border-t border-[#242934] relative overflow-hidden"
    >
      {/* Top Stage Header Bar: Single-Channel Selector */}
      <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#10131A]/95 flex flex-wrap items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
            Pista 3D Automática
          </span>
          <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
          <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
            {LANE_COUNT} trilhas (C–B) · 1 canal ativo
          </span>
        </div>

        {/* Dedicated Single-Channel Selector (works even when Mixer is hidden) */}
        {song && song.tracks.length > 0 && (
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="highway-channel-select"
              className="text-xs text-[#8E98AB] whitespace-nowrap shrink-0"
            >
              Canal na Pista
            </label>
            {selectedTrack && (
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: selectedTrack.color }}
                aria-hidden="true"
              />
            )}
            <select
              id="highway-channel-select"
              aria-label="Selecionar canal único exibido na Pista 3D"
              value={selectedTrackId ?? ''}
              onChange={(e) => onSelectTrack(e.target.value)}
              className="max-w-[280px] px-2.5 py-1 text-xs font-semibold text-[#F3F5F8] bg-[#161B24] hover:bg-[#1C222E] border border-[#283040] hover:border-[#39445A] rounded-md transition-colors cursor-pointer truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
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

      {/* Uninterrupted 3D Perspective Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <canvas
          ref={canvasRef}
          data-testid="highway-canvas"
          className="block w-full h-full"
        />

        {!song && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#11151E]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Apresentação visual automática em perspectiva 3D
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou a música de exemplo e pressione Play para assistir às notas de um canal descendo sincronizadas ao BPM.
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
