import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface FestiveCelebrationProps {
  active: boolean;
  onComplete?: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
  gravity: number;
  kind: 'spark' | 'confetti' | 'mote' | 'star';
  rotation: number;
  rotSpeed: number;
}

const LUXURY_PALETTE = [
  '#B88952', // Or doux
  '#E5BDA7', // Rose champagne
  '#F4EDE5', // Ivoire lumineux
  '#C98267', // Terracotta
  '#FFD98E', // Éclat or clair
  '#D9B8A7', // Rose nude
];

export function FestiveCelebration({ active, onComplete }: FestiveCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!active) return;
    if (prefersReducedMotion) {
      const t = window.setTimeout(() => onComplete?.(), 2400);
      return () => window.clearTimeout(t);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: Particle[] = [];
    const MAX_PARTICLES = 130;

    const spawnFireworkBurst = (cx: number, cy: number, count: number) => {
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) break;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 1.6 + Math.random() * 4.4;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.6,
          size: 2.2 + Math.random() * 2.4,
          color: LUXURY_PALETTE[Math.floor(Math.random() * LUXURY_PALETTE.length)],
          alpha: 1,
          decay: 0.011 + Math.random() * 0.009,
          gravity: 0.045,
          kind: Math.random() > 0.35 ? 'spark' : 'star',
          rotation: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.12,
        });
      }
    };

    const spawnConfettiBatch = (count: number) => {
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) break;
        const fromLeft = i % 2 === 0;
        particles.push({
          x: fromLeft ? Math.random() * (width * 0.28) : width - Math.random() * (width * 0.28),
          y: -10 - Math.random() * 60,
          vx: (Math.random() - 0.5) * 1.8,
          vy: 1.5 + Math.random() * 2.2,
          size: 5 + Math.random() * 5,
          color: LUXURY_PALETTE[Math.floor(Math.random() * LUXURY_PALETTE.length)],
          alpha: 0.95,
          decay: 0.0045 + Math.random() * 0.004,
          gravity: 0.015,
          kind: 'confetti',
          rotation: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.14,
        });
      }
    };

    const spawnFloatingMotes = (count: number) => {
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) break;
        const onEdge = Math.random() > 0.4;
        const x = onEdge
          ? Math.random() > 0.5
            ? Math.random() * width * 0.22
            : width - Math.random() * width * 0.22
          : Math.random() * width;
        particles.push({
          x,
          y: height * (0.25 + Math.random() * 0.7),
          vx: (Math.random() - 0.5) * 0.5,
          vy: -(0.5 + Math.random() * 0.9),
          size: 2.5 + Math.random() * 3.5,
          color: LUXURY_PALETTE[Math.floor(Math.random() * LUXURY_PALETTE.length)],
          alpha: 0.85,
          decay: 0.005 + Math.random() * 0.004,
          gravity: -0.003,
          kind: 'mote',
          rotation: 0,
          rotSpeed: 0,
        });
      }
    };

    // Orchestrated bursts around viewport edges
    spawnFireworkBurst(width * 0.18, height * 0.26, 26);
    spawnFireworkBurst(width * 0.82, height * 0.24, 26);
    spawnConfettiBatch(24);
    spawnFloatingMotes(18);

    const timers = [
      window.setTimeout(() => {
        spawnFireworkBurst(width * 0.5, height * 0.16, 28);
        spawnConfettiBatch(18);
      }, 480),
      window.setTimeout(() => {
        spawnFireworkBurst(width * 0.16, height * 0.48, 22);
        spawnFireworkBurst(width * 0.84, height * 0.46, 22);
      }, 1050),
      window.setTimeout(() => {
        spawnFireworkBurst(width * 0.3, height * 0.2, 20);
        spawnFireworkBurst(width * 0.7, height * 0.2, 20);
        spawnFloatingMotes(14);
      }, 1750),
    ];

    const startTime = performance.now();
    const DURATION_MS = 4800;
    let rafId = 0;

    const drawStar = (cx: number, cy: number, r: number, rot: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * r * 1.9, Math.sin(a) * r * 1.9);
        ctx.lineTo(Math.cos(a + Math.PI / 4) * (r * 0.55), Math.sin(a + Math.PI / 4) * (r * 0.55));
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const tick = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, width, height);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= 0.992;
        p.rotation += p.rotSpeed;
        p.alpha -= p.decay;

        if (p.alpha <= 0.02 || p.y > height + 40) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        ctx.fillStyle = p.color;

        if (p.kind === 'confetti') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.45);
        } else if (p.kind === 'star') {
          drawStar(p.x, p.y, p.size, p.rotation);
        } else if (p.kind === 'mote') {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (elapsed < DURATION_MS || particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
        onComplete?.();
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', resize);
    };
  }, [active, prefersReducedMotion, onComplete]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Subtle golden celebratory halo */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.7, 0.25, 0] }}
        transition={{ duration: prefersReducedMotion ? 1.8 : 3.6, ease: 'easeOut' }}
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 18%, rgba(184, 137, 82, 0.24), transparent 55%), radial-gradient(circle at 15% 40%, rgba(201, 130, 103, 0.16), transparent 48%), radial-gradient(circle at 85% 40%, rgba(229, 189, 167, 0.18), transparent 48%)',
        }}
      />
      {!prefersReducedMotion && <canvas ref={canvasRef} className="block w-full h-full" />}
    </div>
  );
}
