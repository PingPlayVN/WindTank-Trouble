import { BASE_GAMEPLAY, POWERUP_CONFIG } from '../../config/gameplayConfig';
import { computeSafeMuzzleSpawn } from '../../systems/CollisionSystem';
import type {
  PlayerIndex,
  ProjectileKinematics,
  TankKinematics,
  WallRect,
} from '../../types/gameTypes';
import { hasWallOcclusion, pointToSegmentDistSq } from '../geometry';
import type {
  BlackHoleZoneState,
  EnergyBarrierState,
  ProximityMineState,
  SkillDescriptor,
  SkillFireContext,
} from '../types';

export const BLACKHOLE_SKILL_DESCRIPTOR: SkillDescriptor = {
  id: 'blackhole',
  name: 'HỐ ĐEN TRỌNG LỰC',
  hudShort: 'HỐ ĐEN',
  suitTitle: 'Giáp Tinh Vân Chân Không',
  weight: 7,
  dropPercent: 7,
  ammo: 1,
  ammoLabel: '1 LÕI HỐ ĐEN',
  accentColor: 0x7c4dff,
  accentHex: '#651FFF',
  summary:
    'Phóng Lõi Chân Không mở Hố Đen hút xe địch & bẻ cong, cướp quyền mọi đường đạn xoáy về mục tiêu trước khi sụp đổ!',
  traits: [
    'Phóng Lõi Trọng Lực nảy tường (tự mở sau 1.25s hoặc BẤM BẮN LẦN 2 để kích hoạt Hố Đen ngay tại chỗ!)',
    '4.5s Hút Xoáy (2.55 ô): Kéo xe địch khỏi góc nấp & bẻ cong, cướp quyền mọi đạn bay ngang để kết liễu bằng đạn!',
    'SỤP ĐỔ SIÊU TÂN TINH: Bùng nổ quét sạch Mìn & Tường Chắn quanh tâm (chế độ 1 Mạng thuần khống chế 0 sát thương trực tiếp; chế độ Giáp gây 68 sát thương)!',
  ],
};

/**
 * Curves & hijacks projectiles passing through active Black Hole gravitational wells,
 * pulling them into a dramatic relativistic orbital swirl and boosting tangential sling velocity.
 */
export function swirlProjectilesInBlackHoles(
  zones: readonly BlackHoleZoneState[],
  projectiles: ProjectileKinematics[],
  dt: number,
  scaleRatio: number,
): Array<{ x: number; y: number }> {
  const captured: Array<{ x: number; y: number }> = [];
  if (zones.length === 0 || dt <= 0) return captured;

  const maxSpeed =
    BASE_GAMEPLAY.projectileSpeed * scaleRatio * POWERUP_CONFIG.blackHoleBulletSpeedBoost * 1.28;
  const minSpeed = BASE_GAMEPLAY.projectileSpeed * scaleRatio * 0.88;

  for (const p of projectiles) {
    if (!p.active || p.variant === 'blackhole_orb' || p.variant === 'drill') continue;

    for (const bh of zones) {
      if (bh.age >= bh.duration) continue;
      const dx = bh.x - p.x;
      const dy = bh.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > bh.pullRadius || dist < 0.001) continue;

      const falloff = 0.45 + 0.85 * (1 - dist / bh.pullRadius);
      const ux = dx / dist;
      const uy = dy / dist;
      // Counter-clockwise relativistic tangent (`-uy, ux`)
      const tx = -uy;
      const ty = ux;

      const orbitRadius = Math.max(14 * scaleRatio, bh.pullRadius * 0.24);
      const radialSign = dist > orbitRadius ? 1.0 : -0.45;
      const accel = POWERUP_CONFIG.blackHoleBulletSwirlAccel * scaleRatio * falloff;

      p.vx += (ux * radialSign * 0.82 + tx * 0.68) * accel * dt;
      p.vy += (uy * radialSign * 0.82 + ty * 0.68) * accel * dt;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > maxSpeed) {
        p.vx = (p.vx / speed) * maxSpeed;
        p.vy = (p.vy / speed) * maxSpeed;
      } else if (speed < minSpeed && speed > 0.01) {
        p.vx = (p.vx / speed) * minSpeed;
        p.vy = (p.vy / speed) * minSpeed;
      }

      if (p.ownerIndex !== bh.ownerIndex) {
        p.ownerIndex = bh.ownerIndex;
        p.graceTimer = 0;
        p.bounces = Math.max(1, p.bounces);
        captured.push({ x: p.x, y: p.y });
      }
    }
  }

  return captured;
}

/**
 * Applies smooth gravitational pull toward active Black Holes on unshielded, non-phantom tanks.
 * Wall collisions are resolved immediately afterward by the arena physics step so tanks slide along walls cleanly.
 */
export function applyBlackHolePullToTanks(
  zones: readonly BlackHoleZoneState[],
  tanks: TankKinematics[],
  shieldedIndices: ReadonlySet<PlayerIndex>,
  phantomIndices: ReadonlySet<PlayerIndex>,
  walls: readonly WallRect[],
  dt: number,
  scaleRatio: number,
  getPullResistanceScale?: (tankIndex: PlayerIndex) => number,
): PlayerIndex[] {
  const pulledSet = new Set<PlayerIndex>();
  if (zones.length === 0 || dt <= 0) return [];

  for (const bh of zones) {
    if (bh.age >= bh.duration) continue;
    // Slight ramp-up on birth and intensified pull right before collapse!
    const lifeFrac = bh.age / Math.max(0.1, bh.duration);
    const collapseSurge = lifeFrac > 0.75 ? 1.28 : 1.0;

    for (const t of tanks) {
      if (!t.alive) continue;
      if (shieldedIndices.has(t.index) || phantomIndices.has(t.index)) continue;
      if (t.index === bh.ownerIndex && bh.age < 0.65) continue;

      const dx = bh.x - t.x;
      const dy = bh.y - t.y;
      const dist = Math.hypot(dx, dy);
      if (dist > bh.pullRadius + t.radius * 0.5 || dist < 4 * scaleRatio) continue;

      const occluded = hasWallOcclusion(bh.x, bh.y, t.x, t.y, 2.5, walls);
      const wallFactor = occluded ? 0.38 : 1.0;
      const ownerFactor = t.index === bh.ownerIndex ? 0.45 : 1.0;
      const resistScale = getPullResistanceScale ? getPullResistanceScale(t.index) : 1.0;

      const proximity = Math.max(0, 1 - dist / (bh.pullRadius + t.radius));
      const pullSpeed =
        POWERUP_CONFIG.blackHoleTankPullSpeed *
        scaleRatio *
        (0.42 + 0.92 * proximity) *
        wallFactor *
        ownerFactor *
        collapseSurge *
        resistScale;

      const ux = dx / dist;
      const uy = dy / dist;
      // Add subtle orbital drag so pulled tanks spiral dramatically into the horizon
      const tx = -uy * 0.22;
      const ty = ux * 0.22;
      const step = Math.min(dist - 3 * scaleRatio, pullSpeed * dt);
      if (step > 0) {
        t.x += (ux + tx) * step;
        t.y += (uy + ty) * step;
        pulledSet.add(t.index);
      }
    }
  }

  return Array.from(pulledSet);
}

/**
 * Computes the final Supernova Collapse explosion impact when a Black Hole reaches the end of its 4.5s lifespan:
 * - Hits tanks inside `collapseRadius` (including the owner if careless!) unless occluded by a solid maze wall.
 * - Swallows Proximity Mines and shatters Energy Force Barriers within the collapse shockwave.
 */
export function computeBlackHoleCollapseImpact(
  cx: number,
  cy: number,
  collapseRadius: number,
  tanks: readonly TankKinematics[],
  mines: readonly ProximityMineState[],
  barriers: readonly EnergyBarrierState[],
  walls: readonly WallRect[] = [],
): {
  victimIndices: PlayerIndex[];
  clearedMineIds: number[];
  clearedBarrierIds: number[];
} {
  const victimIndices: PlayerIndex[] = [];
  for (const t of tanks) {
    if (!t.alive) continue;
    const d = Math.hypot(t.x - cx, t.y - cy);
    if (d <= collapseRadius + t.radius * 0.72) {
      if (d <= t.radius * 1.4 || !hasWallOcclusion(cx, cy, t.x, t.y, 3.0, walls)) {
        victimIndices.push(t.index);
      }
    }
  }

  const clearedMineIds: number[] = [];
  for (const m of mines) {
    if (m.age >= m.duration) continue;
    if (Math.hypot(m.x - cx, m.y - cy) <= collapseRadius * 1.25 + m.triggerRadius * 0.4) {
      clearedMineIds.push(m.id);
    }
  }

  const barrierRSq = (collapseRadius * 1.2) ** 2;
  const clearedBarrierIds: number[] = [];
  for (const b of barriers) {
    if (b.age >= b.duration) continue;
    if (pointToSegmentDistSq(cx, cy, b.x0, b.y0, b.x1, b.y1) <= barrierRSq) {
      clearedBarrierIds.push(b.id);
    }
  }

  return { victimIndices, clearedMineIds, clearedBarrierIds };
}

export function fireBlackHoleSkill(ctx: SkillFireContext): { fired: boolean; hudDirty: boolean } {
  const {
    tank,
    walls,
    scale,
    consumeBufferedPress,
    projectileSystem,
    effectsSystem,
    audioManager,
    emitNetEvent,
    detonateActiveBlackHoleOrb,
  } = ctx;

  if (!consumeBufferedPress()) return { fired: false, hudDirty: false };

  if (detonateActiveBlackHoleOrb(tank.index)) {
    return { fired: true, hudDirty: true };
  }

  const radius =
    BASE_GAMEPLAY.projectileRadius * POWERUP_CONFIG.blackHoleOrbRadiusMultiplier * scale;
  const speed =
    BASE_GAMEPLAY.projectileSpeed * POWERUP_CONFIG.blackHoleOrbSpeedMultiplier * scale;

  const spawn = computeSafeMuzzleSpawn(
    tank.kinematics.x,
    tank.kinematics.y,
    tank.kinematics.angle,
    tank.getBarrelLength(),
    radius,
    speed,
    walls,
  );

  const proj = projectileSystem.spawnCustomProjectile({
    ownerIndex: tank.index,
    x: spawn.x,
    y: spawn.y,
    vx: spawn.vx,
    vy: spawn.vy,
    radius,
    maxLifetime: POWERUP_CONFIG.blackHoleOrbFlightSec,
    maxBounces: POWERUP_CONFIG.blackHoleOrbMaxBounces,
    graceTimer: spawn.immediateBounce ? 0 : 0.14,
    variant: 'blackhole_orb',
    bounceBehavior: 'reflect',
  });
  if (!proj) return { fired: false, hudDirty: false };

  tank.triggerFireVisual(0.28);
  tank.applyRecoilImpulse(28 * scale);
  audioManager.playBlackHoleLaunch();
  effectsSystem.emitBlackHoleMuzzle(spawn.x, spawn.y, tank.kinematics.angle);
  emitNetEvent({
    kind: 'muzzle_fx',
    variant: 'blackhole_orb',
    x: spawn.x,
    y: spawn.y,
    angle: tank.kinematics.angle,
  });

  const { depleted } = tank.consumeSkillAmmo(1);
  if (depleted) {
    effectsSystem.emitSuitRevert(tank.kinematics.x, tank.kinematics.y);
  }
  return { fired: true, hudDirty: true };
}
