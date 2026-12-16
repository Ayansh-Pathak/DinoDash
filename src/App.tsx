import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  ChromeDinoEngine,
  GameSnapshot,
} from './game/engine';
import { dinoSound } from './game/sound';

const BACKING_SCALE = 2;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ChromeDinoEngine | null>(null);

  const [snapshot, setSnapshot] = useState<GameSnapshot>({
    status: 'IDLE',
    score: 0,
    highScore: 0,
    isNight: false,
  });
  const [hasStarted, setHasStarted] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const engine = new ChromeDinoEngine((next) => {
      setSnapshot(next);
      if (next.status !== 'IDLE') {
        setHasStarted(true);
      }
    });
    engineRef.current = engine;
    setSnapshot(engine.getSnapshot());

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;

      engine.update(dt);

      ctx.save();
      ctx.setTransform(BACKING_SCALE, 0, 0, BACKING_SCALE, 0, 0);
      ctx.imageSmoothingEnabled = false;
      engine.render(ctx);
      ctx.restore();

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) {
          engine.startJump();
        }
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        engine.setDuck(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        engine.endJump();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        engine.setDuck(false);
      }
    };

    const handleBlur = () => {
      engineRef.current?.setDuck(false);
      engineRef.current?.endJump();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    const canvasX = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
    const canvasY = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;

    if (engine.getSnapshot().status === 'GAME_OVER') {
      if (engine.isRestartTarget(canvasX, canvasY)) {
        engine.restart();
      } else {
        engine.startJump();
      }
      return;
    }

    engine.startJump();
  };

  const handleCanvasPointerUp = () => {
    engineRef.current?.endJump();
  };

  const toggleMute = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    const nextMuted = !muted;
    setMuted(nextMuted);
    dinoSound.setMuted(nextMuted);
  };

  const isNight = snapshot.isNight;

  return (
    <div
      className={`min-h-screen w-full transition-colors duration-500 flex flex-col items-center justify-center px-6 py-8 ${
        isNight ? 'bg-[#171717] text-[#acacac]' : 'bg-[#f7f7f7] text-[#535353]'
      }`}
    >
      {/* Subtle sound toggle in top-right */}
      <div className="fixed top-4 right-5 z-10">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? 'Unmute game sound' : 'Mute game sound'}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
            isNight
              ? 'text-[#acacac] hover:bg-white/10 focus-visible:outline-white/50'
              : 'text-[#535353] hover:bg-black/5 focus-visible:outline-black/40'
          }`}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          <span>{muted ? 'Muted' : 'Sound'}</span>
        </button>
      </div>

      {/* Main Chrome Offline Dino Container */}
      <main className="w-full max-w-[780px] flex flex-col">
        {/* Seamless 600x150 Pixel Canvas */}
        <div className="w-full">
          <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH * BACKING_SCALE}
            height={CANVAS_HEIGHT * BACKING_SCALE}
            onPointerDown={handleCanvasPointerDown}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            aria-label="Chrome Dinosaur Game Canvas"
            className="pixel-canvas block w-full h-auto cursor-pointer touch-manipulation"
            style={{ aspectRatio: `${CANVAS_WIDTH} / ${CANVAS_HEIGHT}` }}
          />
        </div>

        {/* Authentic Chrome Offline Error Copy (shown before first jump, fades cleanly when playing) */}
        {!hasStarted ? (
          <section
            aria-label="Offline instructions"
            className="mt-6 pl-1 font-sans transition-opacity duration-200"
          >
            <h1
              className={`text-2xl font-medium tracking-tight mb-3 ${
                isNight ? 'text-[#e5e5e5]' : 'text-[#202124]'
              }`}
            >
              No internet
            </h1>
            <p
              className={`text-[15px] mb-2 ${
                isNight ? 'text-[#9aa0a6]' : 'text-[#5f6368]'
              }`}
            >
              Try:
            </p>
            <ul
              className={`list-disc pl-6 space-y-1 text-[15px] ${
                isNight ? 'text-[#9aa0a6]' : 'text-[#5f6368]'
              }`}
            >
              <li>Checking the network cables, modem, and router</li>
              <li>Reconnecting to Wi-Fi</li>
              <li>Pressing Space or tapping the dinosaur to start</li>
            </ul>
            <p
              className={`mt-5 text-xs tracking-wide ${
                isNight ? 'text-[#757575]' : 'text-[#5f6368]'
              }`}
            >
              ERR_INTERNET_DISCONNECTED
            </p>
          </section>
        ) : (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            {/* Clean keyboard hint */}
            <div
              className={`flex items-center gap-3 text-xs ${
                isNight ? 'text-[#808080]' : 'text-[#757575]'
              }`}
            >
              <span>Space / Up to jump</span>
              <span aria-hidden="true">·</span>
              <span>Down to duck</span>
            </div>

            {/* Touch / Mouse Controls */}
            <div className="flex items-center gap-2 sm:hidden">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  engineRef.current?.setDuck(true);
                }}
                onPointerUp={() => engineRef.current?.setDuck(false)}
                onPointerLeave={() => engineRef.current?.setDuck(false)}
                onPointerCancel={() => engineRef.current?.setDuck(false)}
                className={`px-4 py-2.5 text-xs font-medium rounded border touch-manipulation ${
                  isNight
                    ? 'border-white/20 text-[#dcdcdc] active:bg-white/10'
                    : 'border-black/20 text-[#535353] active:bg-black/10'
                }`}
              >
                Duck
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  engineRef.current?.startJump();
                }}
                onPointerUp={() => engineRef.current?.endJump()}
                onPointerCancel={() => engineRef.current?.endJump()}
                className={`px-5 py-2.5 text-xs font-medium rounded border touch-manipulation ${
                  isNight
                    ? 'border-white/20 text-[#dcdcdc] active:bg-white/10'
                    : 'border-black/20 text-[#535353] active:bg-black/10'
                }`}
              >
                Jump
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
