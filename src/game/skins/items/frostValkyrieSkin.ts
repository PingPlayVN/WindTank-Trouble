import { roundRectPath } from '../../art/canvasUtils';
import { NEUTRAL_SKIN_STATS, type TankSkinModule } from '../types';

const OUTLINE = '#18191B';

export const FROST_VALKYRIE_SKIN: TankSkinModule = {
  descriptor: {
    id: 'frost_valkyrie',
    name: 'Băng Giáp Valkyrie',
    shortName: 'Băng Giá',
    rarity: 'epic',
    rarityLabel: 'SỬ THI',
    rarityColor: 0x00acc1,
    rarityHex: '#00ACC1',
    priceXu: 580000,
    tagline: 'Chiến giáp Bắc Âu phủ tinh thể băng vĩnh cửu — kháng đóng băng tối đa và xoay thân cực nhạy.',
    pros: ['Kháng Băng Giá & làm chậm -65%, Giáp +8%', 'Xoay thân +12% mượt mà trên mọi địa hình'],
    cons: ['Nhịp bắn chuẩn chậm hơn 8%', 'Kích thước thân +3%'],
    stats: {
      ...NEUTRAL_SKIN_STATS,
      radiusScale: 1.03,
      turnSpeedScale: 1.12,
      fireCooldownScale: 1.08,
      armorHpScale: 1.08,
      iceResistRatio: 0.65,
      ccDurationScale: 0.65,
    },
    leavesTreadMarks: false,
    hoverBobAmplitude: 1.2,
  },

  drawChassis(ctx, palette, treadPhase) {
    // Angular Cryo-Wing Stabilizers
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-18, sign * 10);
      ctx.lineTo(-9, sign * 17.5);
      ctx.lineTo(13, sign * 15.5);
      ctx.lineTo(19, sign * 9.5);
      ctx.lineTo(-13, sign * 8);
      ctx.closePath();
      ctx.fillStyle = '#0F2430';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();

      // Frost crystal edge highlight
      const shimmer = 0.55 + 0.45 * Math.sin(treadPhase * 2.2 + sign);
      ctx.strokeStyle = `rgba(128, 222, 234, ${shimmer.toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-8, sign * 14.2);
      ctx.lineTo(12, sign * 12.8);
      ctx.stroke();
    }

    // Main Armored Ice Hull
    this.drawHullClipPath(ctx);
    const grad = ctx.createLinearGradient(-18, -11, 18, 11);
    grad.addColorStop(0, '#E0F7FA');
    grad.addColorStop(0.32, palette.highlightHex);
    grad.addColorStop(0.75, palette.primaryHex);
    grad.addColorStop(1, palette.shadowHex);
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner ice chevron markings
    ctx.save();
    this.drawHullClipPath(ctx);
    ctx.clip();
    ctx.strokeStyle = '#80DEEA';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-8, -9);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-8, 9);
    ctx.moveTo(4, -9);
    ctx.lineTo(11, 0);
    ctx.lineTo(4, 9);
    ctx.stroke();
    ctx.restore();

    this.drawHullClipPath(ctx);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  },

  drawHullClipPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-17, -11);
    ctx.lineTo(12, -11);
    ctx.lineTo(19, -5);
    ctx.lineTo(19, 5);
    ctx.lineTo(12, 11);
    ctx.lineTo(-17, 11);
    ctx.lineTo(-20, 6);
    ctx.lineTo(-20, -6);
    ctx.closePath();
  },

  drawStandardBarrel(ctx, palette) {
    ctx.fillStyle = '#0F2430';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 6, -4.2, 20, 8.4, 2.5);
    ctx.fill();
    ctx.stroke();

    // Glowing cryo core channel along barrel
    ctx.fillStyle = '#4DD0E1';
    ctx.fillRect(9, -1.5, 14, 3);

    // Flared frost muzzle collar
    ctx.fillStyle = palette.highlightHex;
    roundRectPath(ctx, 23, -5.2, 4.5, 10.4, 1.5);
    ctx.fill();
    ctx.stroke();
  },

  drawTurret(ctx, palette) {
    // Hexagonal Valkyrie Turret
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * 10.8;
      const py = Math.sin(a) * 10.2;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = palette.primaryHex;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();

    // Ice Star Core
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 5.2, Math.sin(a) * 5.2);
    }
    ctx.strokeStyle = '#E0F7FA';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#00E5FF';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  },

  drawLiveAura({
    kinematics,
    palette,
    scaleRatio,
    timeSec,
    auraGraphics,
    overlayGraphics,
    trailHistory,
  }) {
    const s = scaleRatio;
    if (trailHistory && trailHistory.length >= 2) {
      for (let i = 0; i < trailHistory.length - 1; i++) {
        const p0 = trailHistory[i];
        const p1 = trailHistory[i + 1];
        const u = 1 - i / trailHistory.length;
        auraGraphics.lineStyle(6.5 * s * u, 0x80deea, 0.25 * u);
        auraGraphics.lineBetween(p0.x, p0.y, p1.x, p1.y);
      }
    }

    const r = 18.2 * s;
    auraGraphics.lineStyle(1.4 * s, 0x4dd0e1, 0.45);
    auraGraphics.strokeCircle(kinematics.x, kinematics.y, r);

    for (let i = 0; i < 2; i++) {
      const a = timeSec * 2.5 + i * Math.PI;
      const sx = kinematics.x + Math.cos(a) * (16.5 * s);
      const sy = kinematics.y + Math.sin(a) * (16.5 * s);
      overlayGraphics.fillStyle(i === 0 ? 0xe0f7fa : palette.highlight, 0.88);
      overlayGraphics.fillCircle(sx, sy, 2.1 * s);
    }
  },
};
