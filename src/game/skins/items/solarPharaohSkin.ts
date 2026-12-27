import { roundRectPath } from '../../art/canvasUtils';
import { NEUTRAL_SKIN_STATS, type TankSkinModule } from '../types';

const OUTLINE = '#18191B';

export const SOLAR_PHARAOH_SKIN: TankSkinModule = {
  descriptor: {
    id: 'solar_pharaoh',
    name: 'Thái Dương Ai Cập',
    shortName: 'Thái Dương',
    rarity: 'legendary',
    rarityLabel: 'HUYỀN THOẠI',
    rarityColor: 0xff8f00,
    rarityHex: '#FF8F00',
    priceXu: 1150000,
    tagline: 'Chiến xa Hoàng Kim rực lửa sa mạc — đèn pha Tác Chiến Đêm cực xa và đạn nảy thêm 1 lần.',
    pros: ['Đạn nảy thêm +1 tường & tốc độ đạn +10%', 'Đèn pha Ban Đêm +35% tầm nhìn & tốc độ +5%'],
    cons: ['Thân xe rộng hơn 6% (dễ trúng đạn hơn)', 'Độ giật khi bắn +10%'],
    stats: {
      ...NEUTRAL_SKIN_STATS,
      radiusScale: 1.06,
      forwardSpeedScale: 1.05,
      backwardSpeedScale: 1.04,
      projectileSpeedScale: 1.1,
      projectileBonusBounces: 1,
      recoilScale: 1.1,
      headlightRangeScale: 1.35,
    },
    leavesTreadMarks: true,
    hoverBobAmplitude: 0,
  },

  drawChassis(ctx, palette, treadPhase) {
    // Golden Scarab Treads
    for (const sign of [-1, 1]) {
      ctx.fillStyle = '#2A1E12';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, -18, sign * 9.2 - 3.6, 36, 7.2, 2.5);
      ctx.fill();
      ctx.stroke();

      // Animated golden tread cleats
      ctx.strokeStyle = '#FFD54F';
      ctx.lineWidth = 1.6;
      const offset = ((treadPhase * 6) % 6 + 6) % 6;
      for (let tx = -15 + offset; tx <= 15; tx += 6) {
        ctx.beginPath();
        ctx.moveTo(tx, sign * 9.2 - 2.6);
        ctx.lineTo(tx, sign * 9.2 + 2.6);
        ctx.stroke();
      }
    }

    // Obsidian & Gold Sun-Chariot Hull
    this.drawHullClipPath(ctx);
    const grad = ctx.createLinearGradient(-18, -11, 18, 11);
    grad.addColorStop(0, '#FFE082');
    grad.addColorStop(0.25, palette.highlightHex);
    grad.addColorStop(0.7, palette.primaryHex);
    grad.addColorStop(1, '#3E2723');
    ctx.fillStyle = grad;
    ctx.fill();

    // Solar trim bands
    ctx.save();
    this.drawHullClipPath(ctx);
    ctx.clip();
    ctx.strokeStyle = '#FFD54F';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-16, -8);
    ctx.lineTo(14, -8);
    ctx.moveTo(-16, 8);
    ctx.lineTo(14, 8);
    ctx.stroke();
    ctx.restore();

    this.drawHullClipPath(ctx);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  },

  drawHullClipPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-16, -11);
    ctx.lineTo(11, -11);
    ctx.lineTo(19, -4);
    ctx.lineTo(19, 4);
    ctx.lineTo(11, 11);
    ctx.lineTo(-16, 11);
    ctx.lineTo(-19, 0);
    ctx.closePath();
  },

  drawStandardBarrel(ctx, palette) {
    ctx.fillStyle = '#3E2723';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 6, -3.8, 21, 7.6, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFD54F';
    ctx.fillRect(8, -1.4, 15, 2.8);

    ctx.fillStyle = palette.primaryHex;
    ctx.beginPath();
    ctx.moveTo(24, -5.2);
    ctx.lineTo(29, -3.2);
    ctx.lineTo(29, 3.2);
    ctx.lineTo(24, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  },

  drawTurret(ctx, palette) {
    // Octagonal Sun-Disc Turret
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(a) * 10.6;
      const py = Math.sin(a) * 10.6;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = palette.primaryHex;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();

    // Inner Golden Sun Ring + Core
    ctx.beginPath();
    ctx.arc(0, 0, 5.4, 0, Math.PI * 2);
    ctx.fillStyle = '#FFD54F';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FF6D00';
    ctx.fill();
  },

  drawLiveAura({
    kinematics,
    scaleRatio,
    timeSec,
    auraGraphics,
    overlayGraphics,
    trailHistory,
  }) {
    const s = scaleRatio;
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 6.5);

    if (trailHistory && trailHistory.length >= 2) {
      for (let i = 0; i < trailHistory.length - 1; i++) {
        const p0 = trailHistory[i];
        const p1 = trailHistory[i + 1];
        const u = 1 - i / trailHistory.length;
        auraGraphics.lineStyle(6.0 * s * u, 0xffb300, 0.24 * u);
        auraGraphics.lineBetween(p0.x, p0.y, p1.x, p1.y);
      }
    }

    const r = 19.0 * s;
    auraGraphics.lineStyle(1.6 * s, 0xffd54f, 0.48 * pulse);
    auraGraphics.strokeCircle(kinematics.x, kinematics.y, r);

    for (let i = 0; i < 4; i++) {
      const a = timeSec * 2.2 + (i * Math.PI) / 2;
      const sx = kinematics.x + Math.cos(a) * (17.5 * s);
      const sy = kinematics.y + Math.sin(a) * (17.5 * s);
      overlayGraphics.fillStyle(i % 2 === 0 ? 0xffd54f : 0xff6d00, 0.9);
      overlayGraphics.fillCircle(sx, sy, 2.0 * s);
    }
  },
};
