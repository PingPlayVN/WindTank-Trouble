import { BASE_GAMEPLAY } from '../../config/gameplayConfig';
import type {
  PlayerIndex,
  ProjectileKinematics,
  TankKinematics,
  WallRect,
} from '../../types/gameTypes';
import type { SkillDescriptor, SkillFireContext } from '../types';

export const SHOCKWAVE_SKILL_DESCRIPTOR: SkillDescriptor = {
  id: 'shockwave',
  name: 'SÓNG XUNG KÍCH',
  hudShort: 'XUNG KÍCH',
  suitTitle: 'Giáp Nam Châm Đẩy Lực',
  weight: 4,
  dropPercent: 4,
  ammo: 1,
  ammoLabel: '1 XUNG KÍCH',
  accentColor: 0xff6d00,
  accentHex: '#FF6D00',
  summary:
    'Phóng vòng sóng từ trường cam-trắng hất ngược toàn bộ đạn bay gần xe và đẩy văng xe địch sát bên!',
  traits: [
    'Phóng vòng sóng xung kích bán kính 2.4 ô quanh xe ngay lập tức khi kích hoạt',
    'ĐẢO CHIỀU & CƯỚP QUYỀN mọi viên đạn trong tầm ảnh hưởng ngược lại hướng cũ (+25% tốc độ)',
    'Đẩy lùi mạnh mọi xe địch ở gần mà không làm xe xuyên tường',
  ],
};

function circleHitsAnyWall(x: number, y: number, r: number, walls: readonly WallRect[]): boolean {
  for (const w of walls) {
    const cx = Math.max(w.x, Math.min(x, w.x + w.width));
    const cy = Math.max(w.y, Math.min(y, w.y + w.height));
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < r * r) {
      return true;
    }
  }
  return false;
}

export interface ShockwavePulseResult {
  reflectedProjectiles: Array<{ x: number; y: number }>;
  pushedTankIndices: PlayerIndex[];
}

/**
 * Pure Shockwave Pulse physics:
 * 1. Reverses all active projectiles inside `radius` away from their incoming direction and hijacks ownership.
 * 2. Pushes rival tanks radially outward in safe micro-steps so they never clip through maze walls.
 */
export function executeShockwavePulse(
  caster: TankKinematics,
  radius: number,
  projectiles: ProjectileKinematics[],
  tanks: readonly TankKinematics[],
  walls: readonly WallRect[],
  scaleRatio: number,
): ShockwavePulseResult {
  const reflectedProjectiles: Array<{ x: number; y: number }> = [];
  const pushedTankIndices: PlayerIndex[] = [];
  const rSq = radius * radius;
  const maxSpeed = BASE_GAMEPLAY.projectileSpeed * scaleRatio * 1.45;

  for (const p of projectiles) {
    if (!p.active) continue;
    const dx = p.x - caster.x;
    const dy = p.y - caster.y;
    if (dx * dx + dy * dy > rSq) continue;
    if (p.ownerIndex === caster.index && p.age < 0.16 && p.bounces === 0) continue;

    const curSpeed = Math.hypot(p.vx, p.vy);
    const boostedSpeed = Math.min(maxSpeed, Math.max(curSpeed * 1.25, BASE_GAMEPLAY.projectileSpeed * scaleRatio));

    if (curSpeed > 1) {
      // Reverse incoming vector cleanly opposite to its previous flight path
      p.vx = (-p.vx / curSpeed) * boostedSpeed;
      p.vy = (-p.vy / curSpeed) * boostedSpeed;
    } else {
      const dist = Math.hypot(dx, dy) || 1;
      p.vx = (dx / dist) * boostedSpeed;
      p.vy = (dy / dist) * boostedSpeed;
    }
    p.ownerIndex = caster.index;
    p.graceTimer = 0.08;
    p.bounces = Math.max(1, p.bounces);
    reflectedProjectiles.push({ x: p.x, y: p.y });
  }

  const maxPushDist = 84 * scaleRatio;
  for (const t of tanks) {
    if (!t.alive || t.index === caster.index) continue;
    const dx = t.x - caster.x;
    const dy = t.y - caster.y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius + t.radius * 0.5) continue;

    const nx = dist > 0.01 ? dx / dist : 1;
    const ny = dist > 0.01 ? dy / dist : 0;
    const falloff = Math.max(0.35, 1 - dist / (radius + t.radius));
    const pushTotal = maxPushDist * falloff;
    const steps = 10;
    const stepLen = pushTotal / steps;

    let moved = false;
    for (let s = 0; s < steps; s++) {
      const candX = t.x + nx * stepLen;
      const candY = t.y + ny * stepLen;
      if (!circleHitsAnyWall(candX, candY, t.radius, walls)) {
        t.x = candX;
        t.y = candY;
        moved = true;
      } else if (!circleHitsAnyWall(candX, t.y, t.radius, walls)) {
        t.x = candX;
        moved = true;
      } else if (!circleHitsAnyWall(t.x, candY, t.radius, walls)) {
        t.y = candY;
        moved = true;
      } else {
        break;
      }
    }

    if (moved) {
      t.vx += nx * 165 * scaleRatio;
      t.vy += ny * 165 * scaleRatio;
      pushedTankIndices.push(t.index);
    }
  }

  return { reflectedProjectiles, pushedTankIndices };
}

export function fireShockwaveSkill(ctx: SkillFireContext): { fired: boolean; hudDirty: boolean } {
  if (!ctx.consumeBufferedPress()) return { fired: false, hudDirty: false };

  const pulseRadius = ctx.arena.cellSize * 2.35;
  const res = executeShockwavePulse(
    ctx.tank.kinematics,
    pulseRadius,
    ctx.projectileSystem.getPool().map((p) => p.kinematics),
    ctx.allTanks.map((t) => t.kinematics),
    ctx.walls,
    ctx.scale,
  );

  ctx.audioManager.playShockwavePulse();
  ctx.effectsSystem.emitShockwavePulse(
    ctx.tank.kinematics.x,
    ctx.tank.kinematics.y,
    pulseRadius,
    res.reflectedProjectiles,
  );
  ctx.emitNetEvent({
    kind: 'hazard_fx',
    sub: 'shockwave_pulse',
    x: ctx.tank.kinematics.x,
    y: ctx.tank.kinematics.y,
    radius: pulseRadius,
  });

  ctx.tank.consumeSkillAmmo(1);
  return { fired: true, hudDirty: true };
}
