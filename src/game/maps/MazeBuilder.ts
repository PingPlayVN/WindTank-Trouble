import { ARENA_VIEWPORT, BASE_GAMEPLAY } from '../config/constants';
import { selectBalancedSpawns } from '../systems/MazeSystem';
import type { BuiltArenaLayout, MazeGridData, SpawnPoint, WallRect } from '../types/gameTypes';

export function computeMergedWallsFromGrid(
  grid: MazeGridData,
  originX: number,
  originY: number,
  cellSize: number,
  wallThickness: number,
): WallRect[] {
  const { cols, rows } = grid;
  const halfWall = wallThickness / 2;
  const walls: WallRect[] = [];

  for (let r = 0; r <= rows; r++) {
    let c = 0;
    while (c < cols) {
      if (!grid.hWalls[r][c]) {
        c++;
        continue;
      }
      const startCol = c;
      while (c < cols && grid.hWalls[r][c]) {
        c++;
      }
      const endCol = c;
      const minX = originX + startCol * cellSize - halfWall;
      const maxX = originX + endCol * cellSize + halfWall;
      const minY = originY + r * cellSize - halfWall;
      const maxY = originY + r * cellSize + halfWall;
      walls.push({
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        width: maxX - minX,
        height: maxY - minY,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  }

  for (let c = 0; c <= cols; c++) {
    let r = 0;
    while (r < rows) {
      if (!grid.vWalls[r][c]) {
        r++;
        continue;
      }
      const startRow = r;
      while (r < rows && grid.vWalls[r][c]) {
        r++;
      }
      const endRow = r;
      const minX = originX + c * cellSize - halfWall;
      const maxX = originX + c * cellSize + halfWall;
      const minY = originY + startRow * cellSize - halfWall;
      const maxY = originY + endRow * cellSize + halfWall;
      walls.push({
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        width: maxX - minX,
        height: maxY - minY,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  }

  return walls;
}

export function rebuildArenaWalls(arena: BuiltArenaLayout): void {
  const updated = computeMergedWallsFromGrid(
    arena.grid,
    arena.originX,
    arena.originY,
    arena.cellSize,
    arena.wallThickness,
  );
  arena.walls.length = 0;
  arena.walls.push(...updated);
}

/**
 * Computes a deterministic 32-bit FNV-1a wall bitmask hash over `hWalls` and `vWalls`
 * so even a single carved or mismatched wall produces a distinct sync signature.
 */
export function computeGridWallHash(grid: MazeGridData): string {
  let hash = 0x811c9dc5;
  hash = Math.imul(hash ^ grid.cols, 0x01000193) >>> 0;
  hash = Math.imul(hash ^ grid.rows, 0x01000193) >>> 0;

  let bitAcc = 0;
  let bitCount = 0;
  const pushBit = (b: boolean) => {
    bitAcc = (bitAcc << 1) | (b ? 1 : 0);
    bitCount++;
    if (bitCount === 16) {
      hash = Math.imul(hash ^ bitAcc, 0x01000193) >>> 0;
      bitAcc = 0;
      bitCount = 0;
    }
  };

  for (let r = 0; r <= grid.rows; r++) {
    const row = grid.hWalls[r];
    for (let c = 0; c < grid.cols; c++) {
      pushBit(Boolean(row?.[c]));
    }
  }
  for (let r = 0; r < grid.rows; r++) {
    const row = grid.vWalls[r];
    for (let c = 0; c <= grid.cols; c++) {
      pushBit(Boolean(row?.[c]));
    }
  }
  if (bitCount > 0) {
    hash = Math.imul(hash ^ ((bitAcc << (16 - bitCount)) | bitCount), 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function computeArenaSyncKey(
  arena: Pick<BuiltArenaLayout, 'grid' | 'originX' | 'originY' | 'cellSize'>,
): string {
  return `${arena.grid.cols}x${arena.grid.rows}@${arena.originX},${arena.originY},${arena.cellSize}#${computeGridWallHash(arena.grid)}`;
}

/**
 * Reconciles `arena.grid` walls in-place when dimensions match, rebuilding `arena.walls`
 * without requiring a disruptive scene restart.
 */
export function syncArenaGridWallsInPlace(
  arena: BuiltArenaLayout,
  sourceGrid: MazeGridData,
): boolean {
  if (arena.grid.cols !== sourceGrid.cols || arena.grid.rows !== sourceGrid.rows) {
    return false;
  }
  let changed = false;
  for (let r = 0; r <= sourceGrid.rows; r++) {
    for (let c = 0; c < sourceGrid.cols; c++) {
      const nextVal = Boolean(sourceGrid.hWalls[r]?.[c]);
      if (arena.grid.hWalls[r][c] !== nextVal) {
        arena.grid.hWalls[r][c] = nextVal;
        changed = true;
      }
    }
  }
  for (let r = 0; r < sourceGrid.rows; r++) {
    for (let c = 0; c <= sourceGrid.cols; c++) {
      const nextVal = Boolean(sourceGrid.vWalls[r]?.[c]);
      if (arena.grid.vWalls[r][c] !== nextVal) {
        arena.grid.vWalls[r][c] = nextVal;
        changed = true;
      }
    }
  }
  arena.grid.id = sourceGrid.id;
  arena.grid.name = sourceGrid.name;
  if (changed) {
    rebuildArenaWalls(arena);
  }
  return changed;
}

/**
 * Converts a logical `MazeGridData` into world-space geometry (`BuiltArenaLayout`),
 * merging collinear wall segments into minimal AABB `WallRect`s with flush square corners.
 */
export interface ArenaViewportSpec {
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly centerX: number;
  readonly centerY: number;
}

export function buildArenaLayout(
  grid: MazeGridData,
  playerCount: number,
  seed: number,
  viewport: ArenaViewportSpec = ARENA_VIEWPORT,
): BuiltArenaLayout {
  const { cols, rows } = grid;

  const rawCellW = Math.floor((viewport.maxWidth - 14) / cols);
  const rawCellH = Math.floor((viewport.maxHeight - 12) / rows);
  const cellSize = Math.max(24, Math.min(96, rawCellW, rawCellH));
  const scaleRatio = cellSize / BASE_GAMEPLAY.referenceCellSize;
  const wallThickness = Math.max(3, Math.round(BASE_GAMEPLAY.wallThickness * scaleRatio));

  const width = cols * cellSize;
  const height = rows * cellSize;
  const originX = Math.round(viewport.centerX - width / 2);
  const originY = Math.round(viewport.centerY - height / 2);

  const walls = computeMergedWallsFromGrid(grid, originX, originY, cellSize, wallThickness);

  const rawSpawns = selectBalancedSpawns(grid, playerCount, seed);
  const spawns: SpawnPoint[] = rawSpawns.map((sp) => ({
    col: sp.col,
    row: sp.row,
    x: originX + (sp.col + 0.5) * cellSize,
    y: originY + (sp.row + 0.5) * cellSize,
    angle: sp.angle,
  }));

  return {
    grid,
    cellSize,
    wallThickness,
    originX,
    originY,
    width,
    height,
    scaleRatio,
    walls,
    spawns,
  };
}
