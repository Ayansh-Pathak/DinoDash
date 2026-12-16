import { dinoSound } from './sound';
import {
  CACTUS_LARGE_A,
  CACTUS_LARGE_B,
  CACTUS_SMALL_A,
  CACTUS_SMALL_B,
  CACTUS_SMALL_C,
  CLOUD_SPRITE,
  DINO_BLINK,
  DINO_CRASH,
  DINO_DUCK_1,
  DINO_DUCK_2,
  DINO_IDLE,
  DINO_RUN_1,
  DINO_RUN_2,
  MOON_PHASES,
  PTERO_WING_DOWN,
  PTERO_WING_UP,
  RESTART_BUTTON,
  STAR_FRAMES,
  SpriteGrid,
  drawPixelText,
  drawSprite,
} from './sprites';

export type RunnerStatus = 'IDLE' | 'PLAYING' | 'GAME_OVER';

export interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GameSnapshot {
  status: RunnerStatus;
  score: number;
  highScore: number;
  isNight: boolean;
}

interface Cloud {
  x: number;
  y: number;
  gap: number;
}

interface Star {
  x: number;
  y: number;
  frame: number;
}

interface HorizonBump {
  x: number;
  width: number;
  yOffset: number;
  height: number;
}

type ObstacleKind = 'CACTUS_SMALL' | 'CACTUS_LARGE' | 'PTERODACTYL';

interface Obstacle {
  kind: ObstacleKind;
  x: number;
  y: number;
  width: number;
  height: number;
  sprites: SpriteGrid[];
  gap: number;
  speedOffset: number;
  wingTimer: number;
  wingFrame: number;
}

export const CANVAS_WIDTH = 600;
export const CANVAS_HEIGHT = 150;
const SPRITE_SCALE = 2;

const GROUND_Y = 139;
const DINO_START_X = 25;
const DINO_STAND_W = 44;
const DINO_STAND_H = 48;
const DINO_DUCK_W = 58;
const DINO_DUCK_H = 30;
const DINO_GROUND_Y = GROUND_Y - DINO_STAND_H + 1; // 92 (feet overlap ground line at 139)
const DINO_DUCK_Y = GROUND_Y - DINO_DUCK_H + 1; // 110

// Exact Chromium T-Rex Runner physics constants (normalized to 60fps)
const INITIAL_SPEED = 6;
const MAX_SPEED = 13;
const ACCELERATION = 0.001;
const INITIAL_JUMP_VELOCITY = -10;
const DROP_VELOCITY = -5;
const GRAVITY = 0.6;
const MIN_JUMP_HEIGHT = 30;
const SPEED_DROP_COEFFICIENT = 3;
const DISTANCE_COEFFICIENT = 0.025;

const ACHIEVEMENT_STEP = 100;
const NIGHT_INTERVAL = 700;
const NIGHT_DURATION_SCORE = 250;
const RESTART_LOCK_MS = 280;

const STORAGE_KEY = 'chrome_dino_high_score_v1';

function boxesOverlap(a: HitBox, b: HitBox): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function getObstacleBoxes(obs: Obstacle): HitBox[] {
  if (obs.kind === 'PTERODACTYL') {
    return [
      { x: obs.x + 6, y: obs.y + 8, w: 14, h: 10 },
      { x: obs.x + 18, y: obs.y + 12, w: 20, h: 12 },
    ];
  }
  if (obs.kind === 'CACTUS_SMALL') {
    return [
      {
        x: obs.x + 3,
        y: obs.y + 4,
        w: Math.max(8, obs.width - 6),
        h: obs.height - 6,
      },
    ];
  }
  return [
    {
      x: obs.x + 4,
      y: obs.y + 5,
      w: Math.max(10, obs.width - 8),
      h: obs.height - 7,
    },
  ];
}

export class ChromeDinoEngine {
  private status: RunnerStatus = 'IDLE';
  private speed = INITIAL_SPEED;
  private distanceRan = 0;
  private highScore = 0;
  private playCount = 0;

  // Intro ground expansion (44px -> 600px on first jump)
  private introPlayed = false;
  private groundRevealWidth = 44;

  // T-Rex state
  private dinoY = DINO_GROUND_Y;
  private jumpVelocity = 0;
  private jumping = false;
  private ducking = false;
  private speedDrop = false;
  private reachedMinHeight = false;
  private runTimer = 0;
  private runFrame = 0;
  private blinkTimer = 0;
  private isBlinking = false;
  private gameOverAt = 0;

  // Milestone score flash
  private lastMilestone = 0;
  private milestoneDisplayValue = 0;
  private milestoneFlashTimer = 0;
  private milestoneFlashCount = 0;
  private milestoneVisible = true;

  // Day/Night cycle
  private isNight = false;
  private nightFade = 0; // 0 = day, 1 = night
  private nightStartScore = 0;
  private nextNightThreshold = NIGHT_INTERVAL;
  private moonPhase = 0;
  private moonX = 480;
  private stars: Star[] = [];

  // World entities
  private clouds: Cloud[] = [];
  private obstacles: Obstacle[] = [];
  private horizonBumps: HorizonBump[] = [];
  private lastObstacleKind: ObstacleKind | null = null;
  private obstacleRepeatCount = 0;

  private onStateChange?: (snapshot: GameSnapshot) => void;
  private lastEmittedScore = -1;
  private lastEmittedNight = false;
  private lastEmittedStatus: RunnerStatus = 'IDLE';

  constructor(onStateChange?: (snapshot: GameSnapshot) => void) {
    this.onStateChange = onStateChange;
    this.highScore = this.loadHighScore();
    this.initHorizon();
    this.initStars();
    this.spawnCloud();
  }

  private loadHighScore(): number {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved ? parseInt(saved, 10) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 99999) : 0;
    } catch {
      return 0;
    }
  }

  private saveHighScore(score: number): void {
    try {
      localStorage.setItem(STORAGE_KEY, String(score));
    } catch {
      // Ignore storage errors
    }
  }

  private initHorizon(): void {
    this.horizonBumps = [];
    for (let x = 0; x < CANVAS_WIDTH + 40; x += 12) {
      if (Math.random() < 0.55) {
        this.horizonBumps.push({
          x: x + Math.floor(Math.random() * 6),
          width: Math.random() < 0.65 ? 2 : 4,
          yOffset:
            Math.random() < 0.25
              ? -1
              : 2 + Math.floor(Math.random() * 7),
          height: 1,
        });
      }
    }
  }

  private initStars(): void {
    this.stars = [
      { x: 110, y: 32, frame: 0 },
      { x: 340, y: 20, frame: 1 },
    ];
  }

  private spawnCloud(): void {
    this.clouds.push({
      x: CANVAS_WIDTH + 20,
      y: 30 + Math.floor(Math.random() * 42),
      gap: 120 + Math.floor(Math.random() * 240),
    });
  }

  public getSnapshot(): GameSnapshot {
    return {
      status: this.status,
      score: this.getScore(),
      highScore: this.highScore,
      isNight: this.isNight,
    };
  }

  public getScore(): number {
    return Math.min(99999, Math.round(this.distanceRan * DISTANCE_COEFFICIENT));
  }

  private emitIfChanged(force = false): void {
    const score = this.getScore();
    if (
      force ||
      score !== this.lastEmittedScore ||
      this.isNight !== this.lastEmittedNight ||
      this.status !== this.lastEmittedStatus
    ) {
      this.lastEmittedScore = score;
      this.lastEmittedNight = this.isNight;
      this.lastEmittedStatus = this.status;
      this.onStateChange?.({
        status: this.status,
        score,
        highScore: this.highScore,
        isNight: this.isNight,
      });
    }
  }

  public startJump(): void {
    if (this.status === 'GAME_OVER') {
      if (performance.now() - this.gameOverAt >= RESTART_LOCK_MS) {
        this.restart();
      }
      return;
    }

    if (this.status === 'IDLE') {
      if (!this.jumping) {
        this.jumping = true;
        this.jumpVelocity = INITIAL_JUMP_VELOCITY;
        this.reachedMinHeight = false;
        this.speedDrop = false;
        this.ducking = false;
        dinoSound.playJump();
      }
      this.status = 'PLAYING';
      this.playCount += 1;
      this.emitIfChanged(true);
      return;
    }

    if (!this.jumping && !this.ducking) {
      this.jumping = true;
      this.jumpVelocity = INITIAL_JUMP_VELOCITY;
      this.reachedMinHeight = false;
      this.speedDrop = false;
      dinoSound.playJump();
    }
  }

  public endJump(): void {
    if (
      this.jumping &&
      this.reachedMinHeight &&
      this.jumpVelocity < DROP_VELOCITY
    ) {
      this.jumpVelocity = DROP_VELOCITY;
    }
  }

  public setDuck(active: boolean): void {
    if (this.status !== 'PLAYING') {
      this.ducking = false;
      this.speedDrop = false;
      return;
    }

    if (active) {
      if (this.jumping) {
        this.speedDrop = true;
        this.ducking = false;
      } else {
        this.ducking = true;
      }
    } else {
      this.ducking = false;
      this.speedDrop = false;
    }
  }

  public restart(): void {
    this.status = 'PLAYING';
    this.playCount += 1;
    this.introPlayed = true;
    this.groundRevealWidth = CANVAS_WIDTH;
    this.speed = INITIAL_SPEED;
    this.distanceRan = 0;

    this.dinoY = DINO_GROUND_Y;
    this.jumpVelocity = 0;
    this.jumping = false;
    this.ducking = false;
    this.speedDrop = false;
    this.reachedMinHeight = false;

    this.obstacles = [];
    this.lastObstacleKind = null;
    this.obstacleRepeatCount = 0;

    this.lastMilestone = 0;
    this.milestoneFlashCount = 0;
    this.milestoneFlashTimer = 0;
    this.milestoneVisible = true;

    this.isNight = false;
    this.nightFade = 0;
    this.nextNightThreshold = NIGHT_INTERVAL;

    this.emitIfChanged(true);
  }

  public isRestartTarget(canvasX: number, canvasY: number): boolean {
    if (this.status !== 'GAME_OVER') return false;
    const btnX = CANVAS_WIDTH / 2 - 18;
    const btnY = 66;
    return (
      canvasX >= btnX - 16 &&
      canvasX <= btnX + 52 &&
      canvasY >= btnY - 16 &&
      canvasY <= btnY + 48
    );
  }

  public update(deltaMs: number): void {
    // Clamp delta to prevent huge jumps when switching tabs
    const clampedMs = Math.min(deltaMs, 50);
    const frameStep = clampedMs / (1000 / 60);

    if (this.status === 'IDLE') {
      this.blinkTimer += clampedMs;
      if (!this.isBlinking && this.blinkTimer > 2800) {
        this.isBlinking = true;
        this.blinkTimer = 0;
      } else if (this.isBlinking && this.blinkTimer > 170) {
        this.isBlinking = false;
        this.blinkTimer = 0;
      }
      return;
    }

    if (this.status === 'GAME_OVER') {
      return;
    }

    // Intro ground expansion animation
    if (!this.introPlayed) {
      if (this.groundRevealWidth < CANVAS_WIDTH) {
        this.groundRevealWidth = Math.min(
          CANVAS_WIDTH,
          this.groundRevealWidth + 24 * frameStep
        );
      }
      if (this.groundRevealWidth >= CANVAS_WIDTH) {
        this.introPlayed = true;
      }
    }

    // Speed & distance progression
    this.distanceRan += this.speed * frameStep;
    if (this.speed < MAX_SPEED) {
      this.speed = Math.min(MAX_SPEED, this.speed + ACCELERATION * frameStep);
    }

    // T-Rex jump physics
    if (this.jumping) {
      const gravityFactor = this.speedDrop ? SPEED_DROP_COEFFICIENT : 1;
      this.dinoY += this.jumpVelocity * frameStep;
      this.jumpVelocity += GRAVITY * gravityFactor * frameStep;

      if (DINO_GROUND_Y - this.dinoY >= MIN_JUMP_HEIGHT) {
        this.reachedMinHeight = true;
      }

      if (this.dinoY >= DINO_GROUND_Y) {
        this.dinoY = DINO_GROUND_Y;
        this.jumpVelocity = 0;
        this.jumping = false;
        if (this.speedDrop) {
          this.ducking = true;
          this.speedDrop = false;
        }
      }
    }

    // Running leg animation
    this.runTimer += clampedMs;
    const legInterval = Math.max(60, 100 - (this.speed - INITIAL_SPEED) * 5);
    if (this.runTimer >= legInterval) {
      this.runTimer = 0;
      this.runFrame = this.runFrame === 0 ? 1 : 0;
    }

    // Horizon scroll
    for (const bump of this.horizonBumps) {
      bump.x -= this.speed * frameStep;
      if (bump.x + bump.width < 0) {
        bump.x += CANVAS_WIDTH + 40;
        bump.yOffset =
          Math.random() < 0.25 ? -1 : 2 + Math.floor(Math.random() * 7);
      }
    }

    // Clouds parallax
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      this.clouds[i].x -= this.speed * 0.2 * frameStep;
      if (this.clouds[i].x < -60) {
        this.clouds.splice(i, 1);
      }
    }
    const lastCloud = this.clouds[this.clouds.length - 1];
    if (
      this.clouds.length < 4 &&
      (!lastCloud || CANVAS_WIDTH - lastCloud.x > lastCloud.gap)
    ) {
      this.spawnCloud();
    }

    // Obstacles movement & spawning (only after intro ground expands)
    if (this.introPlayed || this.distanceRan > 60) {
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        obs.x -= (this.speed + obs.speedOffset) * frameStep;
        if (obs.kind === 'PTERODACTYL') {
          obs.wingTimer += clampedMs;
          if (obs.wingTimer >= 166) {
            obs.wingTimer = 0;
            obs.wingFrame = obs.wingFrame === 0 ? 1 : 0;
          }
        }
        if (obs.x + obs.width < -20) {
          this.obstacles.splice(i, 1);
        }
      }

      this.maybeSpawnObstacle();
    }

    // Score & 100-point milestones
    const score = this.getScore();
    const milestone = Math.floor(score / ACHIEVEMENT_STEP) * ACHIEVEMENT_STEP;
    if (milestone > 0 && milestone > this.lastMilestone) {
      this.lastMilestone = milestone;
      this.milestoneDisplayValue = milestone;
      this.milestoneFlashCount = 0;
      this.milestoneFlashTimer = 0;
      this.milestoneVisible = false;
      dinoSound.playScore();
    }

    if (this.milestoneFlashCount > 0 || !this.milestoneVisible || this.milestoneFlashTimer > 0) {
      if (this.milestoneFlashCount < 8) {
        this.milestoneFlashTimer += clampedMs;
        if (this.milestoneFlashTimer >= 250) {
          this.milestoneFlashTimer = 0;
          this.milestoneVisible = !this.milestoneVisible;
          this.milestoneFlashCount += 1;
          if (this.milestoneFlashCount >= 8) {
            this.milestoneVisible = true;
          }
        }
      }
    }

    // Day / Night cycle (starts every 700 pts, lasts 250 pts)
    if (!this.isNight && score >= this.nextNightThreshold) {
      this.isNight = true;
      this.nightStartScore = score;
      this.moonPhase = (this.moonPhase + 1) % MOON_PHASES.length;
      this.moonX = CANVAS_WIDTH - 90;
    } else if (this.isNight && score - this.nightStartScore >= NIGHT_DURATION_SCORE) {
      this.isNight = false;
      this.nextNightThreshold = score + NIGHT_INTERVAL;
    }

    if (this.isNight) {
      this.nightFade = Math.min(1, this.nightFade + clampedMs / 500);
      this.moonX -= this.speed * 0.05 * frameStep;
      if (this.moonX < -30) this.moonX = CANVAS_WIDTH + 20;
      for (const star of this.stars) {
        star.x -= this.speed * 0.04 * frameStep;
        if (star.x < -15) star.x = CANVAS_WIDTH + 15;
      }
    } else {
      this.nightFade = Math.max(0, this.nightFade - clampedMs / 500);
    }

    // Collision check
    if (this.checkCollision()) {
      this.handleGameOver(score);
    }

    this.emitIfChanged();
  }

  private maybeSpawnObstacle(): void {
    const last = this.obstacles[this.obstacles.length - 1];
    if (last && last.x + last.width + last.gap > CANVAS_WIDTH) {
      return;
    }

    // Choose valid obstacle types for current speed
    const candidates: ObstacleKind[] = ['CACTUS_SMALL', 'CACTUS_LARGE'];
    if (this.speed >= 8.5) {
      candidates.push('PTERODACTYL');
    }

    let kind = candidates[Math.floor(Math.random() * candidates.length)];
    if (kind === this.lastObstacleKind) {
      this.obstacleRepeatCount += 1;
      if (this.obstacleRepeatCount >= 2) {
        const others = candidates.filter((c) => c !== kind);
        kind = others[Math.floor(Math.random() * others.length)];
        this.obstacleRepeatCount = 0;
      }
    } else {
      this.obstacleRepeatCount = 0;
    }
    this.lastObstacleKind = kind;

    if (kind === 'PTERODACTYL') {
      const heights = [100, 75, 50];
      const y = heights[Math.floor(Math.random() * heights.length)];
      const width = 46;
      const minGap = Math.round(width * this.speed + 150 * 0.6);
      const maxGap = Math.round(minGap * 1.5);
      const gap = minGap + Math.floor(Math.random() * (maxGap - minGap + 1));
      const speedOffset = Math.random() < 0.5 ? 0.8 : -0.8;

      this.obstacles.push({
        kind,
        x: CANVAS_WIDTH + 10,
        y,
        width,
        height: 32,
        sprites: [PTERO_WING_DOWN],
        gap,
        speedOffset,
        wingTimer: 0,
        wingFrame: 0,
      });
      return;
    }

    // Cacti cluster size scales smoothly with speed
    let maxCluster = 1;
    if (this.speed >= 6.4) maxCluster = 2;
    if (this.speed >= 7.6) maxCluster = 3;
    const count = 1 + Math.floor(Math.random() * maxCluster);

    if (kind === 'CACTUS_SMALL') {
      const pool = [CACTUS_SMALL_A, CACTUS_SMALL_B, CACTUS_SMALL_C];
      const sprites: SpriteGrid[] = [];
      for (let i = 0; i < count; i++) {
        sprites.push(pool[Math.floor(Math.random() * pool.length)]);
      }
      const singleW = 16;
      const width = count * singleW + (count - 1) * 2;
      const height = 36;
      const minGap = Math.round(width * this.speed + 120 * 0.6);
      const maxGap = Math.round(minGap * 1.5);
      const gap = minGap + Math.floor(Math.random() * (maxGap - minGap + 1));

      this.obstacles.push({
        kind,
        x: CANVAS_WIDTH + 10,
        y: GROUND_Y - height + 1,
        width,
        height,
        sprites,
        gap,
        speedOffset: 0,
        wingTimer: 0,
        wingFrame: 0,
      });
    } else {
      const pool = [CACTUS_LARGE_A, CACTUS_LARGE_B];
      const sprites: SpriteGrid[] = [];
      for (let i = 0; i < count; i++) {
        sprites.push(pool[Math.floor(Math.random() * pool.length)]);
      }
      const singleW = 24;
      const width = count * singleW + (count - 1) * 2;
      const height = 50;
      const minGap = Math.round(width * this.speed + 120 * 0.6);
      const maxGap = Math.round(minGap * 1.5);
      const gap = minGap + Math.floor(Math.random() * (maxGap - minGap + 1));

      this.obstacles.push({
        kind,
        x: CANVAS_WIDTH + 10,
        y: GROUND_Y - height + 1,
        width,
        height,
        sprites,
        gap,
        speedOffset: 0,
        wingTimer: 0,
        wingFrame: 0,
      });
    }
  }

  private getDinoHitBoxes(): HitBox[] {
    if (this.ducking && !this.jumping) {
      return [
        {
          x: DINO_START_X + 2,
          y: DINO_DUCK_Y + 4,
          w: DINO_DUCK_W - 6,
          h: DINO_DUCK_H - 6,
        },
      ];
    }

    const y = this.dinoY;
    return [
      { x: DINO_START_X + 22, y: y + 2, w: 17, h: 14 }, // Head
      { x: DINO_START_X + 4, y: y + 16, w: 28, h: 15 }, // Torso
      { x: DINO_START_X + 10, y: y + 31, w: 16, h: 14 }, // Legs
    ];
  }

  private checkCollision(): boolean {
    const dinoBoxes = this.getDinoHitBoxes();
    for (const obs of this.obstacles) {
      // Quick broad-phase rejection
      if (
        obs.x > DINO_START_X + DINO_DUCK_W + 4 ||
        obs.x + obs.width < DINO_START_X
      ) {
        continue;
      }
      const obsBoxes = getObstacleBoxes(obs);
      for (const db of dinoBoxes) {
        for (const ob of obsBoxes) {
          if (boxesOverlap(db, ob)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private handleGameOver(finalScore: number): void {
    this.status = 'GAME_OVER';
    this.gameOverAt = performance.now();
    this.ducking = false;
    this.speedDrop = false;
    this.milestoneVisible = true;
    this.milestoneFlashCount = 8;

    if (finalScore > this.highScore) {
      this.highScore = finalScore;
      this.saveHighScore(finalScore);
    }

    dinoSound.playHit();
    this.emitIfChanged(true);
  }

  public render(ctx: CanvasRenderingContext2D): void {
    // Interpolate palette smoothly between Day and Night
    const t = this.nightFade;
    const bgR = Math.round(247 + (23 - 247) * t);
    const bgG = Math.round(247 + (23 - 247) * t);
    const bgB = Math.round(247 + (23 - 247) * t);
    const bgColor = `rgb(${bgR}, ${bgG}, ${bgB})`;

    const fgR = Math.round(83 + (172 - 83) * t);
    const fgG = Math.round(83 + (172 - 83) * t);
    const fgB = Math.round(83 + (172 - 83) * t);
    const fgColor = `rgb(${fgR}, ${fgG}, ${fgB})`;

    const cloudR = Math.round(218 + (70 - 218) * t);
    const cloudColor = `rgb(${cloudR}, ${cloudR}, ${cloudR})`;

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Night stars & moon
    if (this.nightFade > 0.05) {
      ctx.save();
      ctx.globalAlpha = this.nightFade;
      const starColor = '#8c8c8c';
      for (const star of this.stars) {
        drawSprite(ctx, STAR_FRAMES[star.frame], star.x, star.y, SPRITE_SCALE, starColor, bgColor);
      }
      drawSprite(
        ctx,
        MOON_PHASES[this.moonPhase],
        this.moonX,
        28,
        SPRITE_SCALE,
        '#bdbdbd',
        bgColor
      );
      ctx.restore();
    }

    // Clouds
    for (const cloud of this.clouds) {
      drawSprite(ctx, CLOUD_SPRITE, cloud.x, cloud.y, SPRITE_SCALE, cloudColor, bgColor);
    }

    // Horizon line (clipped to groundRevealWidth during intro)
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      this.introPlayed ? 0 : DINO_START_X - 4,
      0,
      this.introPlayed ? CANVAS_WIDTH : this.groundRevealWidth,
      CANVAS_HEIGHT
    );
    ctx.clip();

    ctx.fillStyle = fgColor;
    ctx.fillRect(0, GROUND_Y, CANVAS_WIDTH, 1);

    for (const bump of this.horizonBumps) {
      ctx.fillRect(
        Math.round(bump.x),
        GROUND_Y + bump.yOffset,
        bump.width,
        bump.height
      );
    }
    ctx.restore();

    // Obstacles
    for (const obs of this.obstacles) {
      if (obs.kind === 'PTERODACTYL') {
        const sprite = obs.wingFrame === 0 ? PTERO_WING_DOWN : PTERO_WING_UP;
        drawSprite(ctx, sprite, obs.x, obs.y, SPRITE_SCALE, fgColor, bgColor);
      } else {
        let offsetX = obs.x;
        const unitW = obs.kind === 'CACTUS_SMALL' ? 18 : 26;
        for (const sprite of obs.sprites) {
          drawSprite(ctx, sprite, offsetX, obs.y, SPRITE_SCALE, fgColor, bgColor);
          offsetX += unitW;
        }
      }
    }

    // T-Rex
    if (this.status === 'GAME_OVER') {
      const crashY = Math.min(this.dinoY, DINO_GROUND_Y);
      drawSprite(ctx, DINO_CRASH, DINO_START_X, crashY, SPRITE_SCALE, fgColor, bgColor);
    } else if (this.status === 'IDLE') {
      const idleSprite = this.isBlinking ? DINO_BLINK : DINO_IDLE;
      drawSprite(ctx, idleSprite, DINO_START_X, DINO_GROUND_Y, SPRITE_SCALE, fgColor, bgColor);
    } else if (this.jumping) {
      drawSprite(ctx, DINO_IDLE, DINO_START_X, this.dinoY, SPRITE_SCALE, fgColor, bgColor);
    } else if (this.ducking) {
      const duckSprite = this.runFrame === 0 ? DINO_DUCK_1 : DINO_DUCK_2;
      drawSprite(ctx, duckSprite, DINO_START_X, DINO_DUCK_Y, SPRITE_SCALE, fgColor, bgColor);
    } else {
      const runSprite = this.runFrame === 0 ? DINO_RUN_1 : DINO_RUN_2;
      drawSprite(ctx, runSprite, DINO_START_X, DINO_GROUND_Y, SPRITE_SCALE, fgColor, bgColor);
    }

    // Score HUD (only shown once game starts or high score exists)
    const currentScore = this.getScore();
    if (this.playCount > 0 || this.highScore > 0) {
      const rightEdge = CANVAS_WIDTH - 10;
      const digitScale = 2;
      const charStep = 5 * digitScale + 2; // 12px per character
      const scoreY = 12;

      const displayedScore =
        this.milestoneFlashCount < 8 && this.milestoneDisplayValue > 0
          ? this.milestoneDisplayValue
          : currentScore;
      const scoreStr = String(displayedScore).padStart(5, '0');
      const scoreX = rightEdge - scoreStr.length * charStep;

      if (this.milestoneVisible) {
        drawPixelText(ctx, scoreStr, scoreX, scoreY, digitScale, fgColor, 2);
      }

      if (this.highScore > 0) {
        const hiStr = `HI ${String(this.highScore).padStart(5, '0')}`;
        const hiX = scoreX - 18 - hiStr.length * charStep;
        ctx.save();
        ctx.globalAlpha = 0.72;
        drawPixelText(ctx, hiStr, hiX, scoreY, digitScale, fgColor, 2);
        ctx.restore();
      }
    }

    // Game Over Overlay
    if (this.status === 'GAME_OVER') {
      const title = 'G A M E   O V E R';
      const titleScale = 2;
      const titleStep = 5 * titleScale + 1;
      const titleWidth = title.length * titleStep - 1;
      const titleX = (CANVAS_WIDTH - titleWidth) / 2;
      drawPixelText(ctx, title, titleX, 40, titleScale, fgColor, 1);

      const btnX = CANVAS_WIDTH / 2 - 18;
      const btnY = 66;
      drawSprite(ctx, RESTART_BUTTON, btnX, btnY, SPRITE_SCALE, fgColor, bgColor);
    }
  }
}
