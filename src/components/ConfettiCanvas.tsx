import {useEffect, useRef} from 'react';

interface ConfettiCanvasProps {
  burstKey: number;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  tiltAngle: number;
  tiltSpeed: number;
  gravity: number;
  drag: number;
  opacity: number;
  shape: 'rect' | 'ribbon';
}

const COLORS = [
  '#DC2626', // Festival Crimson
  '#2563EB', // Royal Cobalt
  '#D97706', // Burnished Gold
  '#059669', // Emerald
  '#F59E0B', // Marigold
  '#111827', // Obsidian Ink
];

function createCannonParticles(
  originX: number,
  originY: number,
  baseAngleDeg: number,
  spreadDeg: number,
  count: number,
  powerMin: number,
  powerMax: number,
): ConfettiParticle[] {
  const particles: ConfettiParticle[] = [];
  for (let i = 0; i < count; i++) {
    const angle = ((baseAngleDeg + (Math.random() - 0.5) * spreadDeg) * Math.PI) / 180;
    const speed = powerMin + Math.random() * (powerMax - powerMin);
    const isRibbon = Math.random() > 0.68;
    particles.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: isRibbon ? 5 + Math.random() * 4 : 7 + Math.random() * 5,
      h: isRibbon ? 14 + Math.random() * 8 : 7 + Math.random() * 5,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.22,
      tiltAngle: Math.random() * Math.PI * 2,
      tiltSpeed: 0.08 + Math.random() * 0.14,
      gravity: 0.24 + Math.random() * 0.12,
      drag: 0.982 + Math.random() * 0.008,
      opacity: 1,
      shape: isRibbon ? 'ribbon' : 'rect',
    });
  }
  return particles;
}

export function ConfettiCanvas({burstKey}: ConfettiCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (burstKey === 0) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const w = window.innerWidth;
    const h = window.innerHeight;

    const particles: ConfettiParticle[] = [
      // Left stage cannon
      ...createCannonParticles(w * 0.08, h * 0.78, -62, 42, 75, 11, 21),
      // Right stage cannon
      ...createCannonParticles(w * 0.92, h * 0.78, -118, 42, 75, 11, 21),
      // Center crown burst
      ...createCannonParticles(w * 0.5, h * 0.22, -90, 150, 65, 5, 13),
    ];

    let rafId = 0;
    const startTime = performance.now();
    const maxDurationMs = 4500;

    const render = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let aliveCount = 0;
      for (const p of particles) {
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.rotationSpeed;
        p.tiltAngle += p.tiltSpeed;

        if (elapsed > 2600) {
          p.opacity = Math.max(0, p.opacity - 0.022);
        }

        if (p.opacity <= 0.01 || p.y > window.innerHeight + 60) {
          continue;
        }
        aliveCount++;

        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, Math.cos(p.tiltAngle));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (aliveCount > 0 && elapsed < maxDurationMs) {
        rafId = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [burstKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50"
    />
  );
}
