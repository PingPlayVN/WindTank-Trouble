import Phaser from 'phaser';
import { DESIGN_HEIGHT, DESIGN_WIDTH, UI_COLORS } from '../../game/config/constants';
import { audioManager } from '../../game/managers/AudioManager';
import {
  appendRoomCodeKey,
  normalizeRoomCode,
  parsePastedRoomCode,
  ROOM_CODE_LENGTH,
} from '../../game/network/roomCode';
import {
  animateModalOpen,
  createArcadeButton,
  createModalScrim,
  type ArcadeButtonHandle,
} from './ArcadeWidgets';

export interface RoomCodeKeyboardModalOptions {
  initialCode?: string;
  onCodeChange?: (code: string) => void;
  onSubmit: (code: string) => void;
  onClose: () => void;
}

const KEYPAD_ROWS: ReadonlyArray<ReadonlyArray<string>> = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

interface SlotVisual {
  container: Phaser.GameObjects.Container;
  lip: Phaser.GameObjects.Graphics;
  box: Phaser.GameObjects.Graphics;
  charText: Phaser.GameObjects.Text;
  cursorBar: Phaser.GameObjects.Rectangle;
}

/**
 * In-Game Virtual Keyboard Modal crafted in WindTank Trouble's flat-vector maze-blueprint
 * & tactile 3D-bevel arcade graphic style.
 *
 * Keeps mobile & desktop players inside Fullscreen / Landscape orientation without triggering
 * sideways OS browser `window.prompt` dialogs when entering a `WT-XXXX` P2P room code.
 */
export class RoomCodeKeyboardModal {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly contentRoot: Phaser.GameObjects.Container;
  private readonly onCodeChange?: (code: string) => void;
  private readonly onSubmitCallback: (code: string) => void;
  private readonly onCloseCallback: () => void;

  private codeBuffer: string;
  private keyHistory: string;
  private closed = false;

  private readonly slotVisuals: SlotVisual[] = [];
  private hintText!: Phaser.GameObjects.Text;
  private submitBtn!: ArcadeButtonHandle;
  private clearBtn!: ArcadeButtonHandle;
  private cursorPulseTween: Phaser.Tweens.Tween | null = null;

  private readonly onWindowKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onWindowPasteBound: (e: ClipboardEvent) => void;

  constructor(scene: Phaser.Scene, opts: RoomCodeKeyboardModalOptions) {
    this.scene = scene;
    this.onCodeChange = opts.onCodeChange;
    this.onSubmitCallback = opts.onSubmit;
    this.onCloseCallback = opts.onClose;

    const cleanInit = normalizeRoomCode(opts.initialCode ?? '').slice(0, ROOM_CODE_LENGTH);
    this.codeBuffer = cleanInit;
    this.keyHistory = cleanInit;

    this.container = scene.add.container(0, 0).setDepth(240);
    this.contentRoot = scene.add.container(0, 0);

    this.onWindowKeyDownBound = (e: KeyboardEvent) => this.handleWindowKeyDown(e);
    this.onWindowPasteBound = (e: ClipboardEvent) => this.handleWindowPaste(e);
    window.addEventListener('keydown', this.onWindowKeyDownBound, true);
    window.addEventListener('paste', this.onWindowPasteBound, true);

    this.build();
  }

  public getCode(): string {
    return this.codeBuffer;
  }

  private build(): void {
    const scrim = createModalScrim(this.scene, 0x111317, 0.56);
    scrim.on('pointerdown', () => {
      this.close();
    });

    const panelW = 868;
    const panelH = 612;
    const px = DESIGN_WIDTH / 2;
    const py = DESIGN_HEIGHT / 2;
    const left = px - panelW / 2;
    const top = py - panelH / 2;

    // 1. Main Blueprint Card Shell (crisp white surface + dark ink drop-shadow + thick ink border)
    const panel = this.scene.add.graphics();
    panel.fillStyle(0x1d1f22, 0.26);
    panel.fillRoundedRect(left + 6, top + 8, panelW, panelH, 16);
    panel.fillStyle(UI_COLORS.cardBg, 1);
    panel.fillRoundedRect(left, top, panelW, panelH, 16);

    // Subtle internal maze-blueprint grid & corner maze wall segments (authentic Tank Trouble feel)
    panel.lineStyle(1, 0xECEEEB, 0.95);
    for (let gx = left + 44; gx < left + panelW - 24; gx += 44) {
      panel.lineBetween(gx, top + 72, gx, top + panelH - 18);
    }
    for (let gy = top + 96; gy < top + panelH - 18; gy += 44) {
      panel.lineBetween(left + 16, gy, left + panelW - 16, gy);
    }
    panel.fillStyle(0xE2E5E1, 0.8);
    panel.fillRoundedRect(left + 22, top + 84, 56, 6, 2);
    panel.fillRoundedRect(left + 22, top + 84, 6, 44, 2);
    panel.fillRoundedRect(left + panelW - 78, top + panelH - 30, 56, 6, 2);
    panel.fillRoundedRect(left + panelW - 28, top + panelH - 70, 6, 46, 2);

    // Warm Header Strip inside top of card
    panel.fillStyle(0xF4F6F8, 1);
    panel.fillRoundedRect(left + 3, top + 3, panelW - 6, 64, {
      tl: 14,
      tr: 14,
      bl: 0,
      br: 0,
    });
    panel.lineStyle(2.2, 0xDFE3E8, 1);
    panel.lineBetween(left + 3, top + 67, left + panelW - 3, top + 67);

    // Outer Bold Vector Ink Border
    panel.lineStyle(3.2, UI_COLORS.inkDark, 1);
    panel.strokeRoundedRect(left, top, panelW, panelH, 16);

    // Block scrim click-through when clicking anywhere on the panel body
    const panelBlocker = this.scene.add
      .zone(px, py, panelW, panelH)
      .setOrigin(0.5, 0.5)
      .setInteractive();

    // 2. Header Title + Perched Red & Blue Mini Tanks + Close `✕` Button
    const headerItems: Phaser.GameObjects.GameObject[] = [];
    if (this.scene.textures.exists('tank_red_0') && this.scene.textures.exists('tank_shadow')) {
      const lShadow = this.scene.add
        .image(left + 44, top + 37, 'tank_shadow')
        .setScale(0.76)
        .setRotation(0.22);
      const lTank = this.scene.add
        .image(left + 42, top + 35, 'tank_red_0')
        .setScale(0.76)
        .setRotation(0.22);
      headerItems.push(lShadow, lTank);
    }
    if (this.scene.textures.exists('tank_blue_0') && this.scene.textures.exists('tank_shadow')) {
      const rShadow = this.scene.add
        .image(left + 88, top + 37, 'tank_shadow')
        .setScale(0.76)
        .setRotation(-2.9);
      const rTank = this.scene.add
        .image(left + 86, top + 35, 'tank_blue_0')
        .setScale(0.76)
        .setRotation(-2.9);
      headerItems.push(rShadow, rTank);
    }

    const titleText = this.scene.add
      .text(px + 10, top + 35, '🔑 BÀN PHÍM NHẬP MÃ PHÒNG ONLINE', {
        fontFamily: "'Segoe UI', 'Inter', system-ui, sans-serif",
        fontSize: '21px',
        fontStyle: '900',
        color: UI_COLORS.inkDarkHex,
      })
      .setOrigin(0.5, 0.5);

    const closeTopBtn = createArcadeButton(this.scene, {
      x: left + panelW - 38,
      y: top + 34,
      width: 42,
      height: 38,
      lipHeight: 3,
      label: '✕',
      fontSize: 16,
      fillColor: 0xFFEBEE,
      hoverColor: 0xFFCDD2,
      textColor: '#C62828',
      onClick: () => this.close(),
    });

    this.container.add([scrim, this.contentRoot]);
    this.contentRoot.add([
      panelBlocker,
      panel,
      ...headerItems,
      titleText,
      closeTopBtn.container,
    ]);

    // 3. Console Display Row: `[ WT - ]  [ _ ] [ _ ] [ _ ] [ _ ]   [ 📋 DÁN MÃ ] [ 🗑 XÓA HẾT ]`
    const consoleY = top + 128;

    // Recessed console tray behind WT- badge & 4 character tiles
    const tray = this.scene.add.graphics();
    tray.fillStyle(0xEEF1F4, 1);
    tray.fillRoundedRect(left + 32, consoleY - 48, 520, 96, 14);
    tray.lineStyle(2.4, 0xCFD8DC, 1);
    tray.strokeRoundedRect(left + 32, consoleY - 48, 520, 96, 14);
    this.contentRoot.add(tray);

    // Fixed `WT -` Armored Prefix Badge
    const prefixX = left + 106;
    const prefixGfx = this.scene.add.graphics();
    prefixGfx.fillStyle(0xC17900, 1);
    prefixGfx.fillRoundedRect(prefixX - 54, consoleY - 33 + 3.5, 108, 66, 10);
    prefixGfx.fillStyle(0xFFF8E1, 1);
    prefixGfx.fillRoundedRect(prefixX - 54, consoleY - 33, 108, 66, 10);
    prefixGfx.lineStyle(2.6, UI_COLORS.inkDark, 1);
    prefixGfx.strokeRoundedRect(prefixX - 54, consoleY - 33, 108, 66, 10);

    const prefixTxt = this.scene.add
      .text(prefixX, consoleY, 'WT -', {
        fontFamily: "'Consolas', 'Segoe UI', monospace",
        fontSize: '28px',
        fontStyle: '900',
        color: '#E65100',
      })
      .setOrigin(0.5, 0.5);
    this.contentRoot.add([prefixGfx, prefixTxt]);

    // 4 Tactile 3D Character Slots
    const slotW = 74;
    const slotGap = 12;
    const firstSlotX = left + 216;

    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const sx = firstSlotX + i * (slotW + slotGap);
      const slotContainer = this.scene.add.container(sx, consoleY);
      const lip = this.scene.add.graphics();
      const box = this.scene.add.graphics();

      const charText = this.scene.add
        .text(0, -1, '', {
          fontFamily: "'Consolas', 'Segoe UI', monospace",
          fontSize: '36px',
          fontStyle: '900',
          color: UI_COLORS.inkDarkHex,
        })
        .setOrigin(0.5, 0.5);

      const cursorBar = this.scene.add
        .rectangle(0, 20, 30, 4.5, 0x1E88E5, 1)
        .setOrigin(0.5, 0.5);

      slotContainer.add([lip, box, charText, cursorBar]);
      this.slotVisuals.push({
        container: slotContainer,
        lip,
        box,
        charText,
        cursorBar,
      });
      this.contentRoot.add(slotContainer);
    }

    // Pulse animation for the active cursor underline
    this.cursorPulseTween = this.scene.tweens.add({
      targets: this.slotVisuals.map((s) => s.cursorBar),
      alpha: { from: 1, to: 0.22 },
      duration: 520,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Utility buttons to the right of the 4-slot tray: `📋 DÁN MÃ` & `🗑 XÓA HẾT`
    const pasteBtn = createArcadeButton(this.scene, {
      x: left + 636,
      y: consoleY,
      width: 128,
      height: 64,
      lipHeight: 3.5,
      label: '📋 DÁN MÃ',
      fontSize: 14,
      fillColor: 0xE3F2FD,
      hoverColor: 0xBBDEFB,
      textColor: '#0D47A1',
      onClick: () => {
        void this.pasteFromClipboard();
      },
    });

    this.clearBtn = createArcadeButton(this.scene, {
      x: left + 776,
      y: consoleY,
      width: 120,
      height: 64,
      lipHeight: 3.5,
      label: '🗑 XÓA HẾT',
      fontSize: 13.5,
      fillColor: UI_COLORS.cardAltBg,
      hoverColor: 0xD5D9DE,
      textColor: UI_COLORS.inkDarkHex,
      onClick: () => {
        this.clearAll();
      },
    });

    this.hintText = this.scene.add
      .text(
        px,
        consoleY + 64,
        'Chạm các phím bên dưới (hoặc gõ phím cứng) để nhập 4 ký tự sau WT-  •  Ví dụ: 4829',
        {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '13px',
          fontStyle: '700',
          color: UI_COLORS.inkMutedHex,
        },
      )
      .setOrigin(0.5, 0.5);

    this.contentRoot.add([pasteBtn.container, this.clearBtn.container, this.hintText]);

    // 4. Tactile 3D Arcade QWERTY + Number Keypad Matrix
    const keyW = 68;
    const keyH = 50;
    const gapX = 9;
    const rowStartY = top + 240;
    const rowStepY = 64;

    KEYPAD_ROWS.forEach((rowKeys, rowIdx) => {
      const ry = rowStartY + rowIdx * rowStepY;
      const isNumberRow = rowIdx === 0;
      const isBottomLetterRow = rowIdx === 3;

      // On Row 4 (`Z..M`), append the wide `⌫ XÓA` backspace key seamlessly on the right!
      const backspaceW = 128;
      const totalRowW = isBottomLetterRow
        ? rowKeys.length * keyW + rowKeys.length * gapX + backspaceW
        : rowKeys.length * keyW + (rowKeys.length - 1) * gapX;

      let cursorX = px - totalRowW / 2;

      for (const keyChar of rowKeys) {
        const kx = cursorX + keyW / 2;
        const keyBtn = createArcadeButton(this.scene, {
          x: kx,
          y: ry,
          width: keyW,
          height: keyH,
          lipHeight: 3.5,
          label: keyChar,
          fontSize: 21,
          fillColor: isNumberRow ? 0xFFFDF2 : 0xFFFFFF,
          hoverColor: isNumberRow ? 0xFFF3C4 : 0xE3F2FD,
          textColor: UI_COLORS.inkDarkHex,
          onClick: () => {
            this.pushKey(keyChar);
          },
        });
        this.contentRoot.add(keyBtn.container);
        cursorX += keyW + gapX;
      }

      if (isBottomLetterRow) {
        const bx = cursorX + backspaceW / 2;
        const backspaceBtn = createArcadeButton(this.scene, {
          x: bx,
          y: ry,
          width: backspaceW,
          height: keyH,
          lipHeight: 3.5,
          label: '⌫ XÓA',
          fontSize: 15.5,
          fillColor: 0xFFEBEE,
          hoverColor: 0xFFCDD2,
          textColor: '#C62828',
          onClick: () => {
            this.backspace();
          },
        });
        this.contentRoot.add(backspaceBtn.container);
      }
    });

    // 5. Bottom Footer Actions: `← ĐÓNG BÀN PHÍM` & `🔌 KẾT NỐI VÀO PHÒNG`
    const footerY = top + panelH - 52;

    const cancelBtn = createArcadeButton(this.scene, {
      x: px - 224,
      y: footerY,
      width: 212,
      height: 52,
      lipHeight: 4,
      label: '← ĐÓNG BÀN PHÍM',
      fontSize: 14.5,
      fillColor: UI_COLORS.cardAltBg,
      hoverColor: 0xD5D9DE,
      textColor: UI_COLORS.inkDarkHex,
      onClick: () => {
        this.close();
      },
    });

    this.submitBtn = createArcadeButton(this.scene, {
      x: px + 114,
      y: footerY,
      width: 428,
      height: 52,
      lipHeight: 4,
      label: '🔌 KẾT NỐI VÀO PHÒNG NGAY',
      fontSize: 16.5,
      fillColor: 0x1E88E5,
      hoverColor: 0x2196F3,
      textColor: '#FFFFFF',
      onClick: () => {
        this.trySubmit();
      },
    });

    this.contentRoot.add([cancelBtn.container, this.submitBtn.container]);

    this.refreshVisualState();
    animateModalOpen(this.scene, scrim, this.contentRoot);
  }

  private refreshVisualState(popSlotIndex = -1): void {
    const activeIdx = Math.min(this.codeBuffer.length, ROOM_CODE_LENGTH - 1);
    const isComplete = this.codeBuffer.length >= ROOM_CODE_LENGTH;

    this.slotVisuals.forEach((slot, idx) => {
      const ch = this.codeBuffer[idx] ?? '';
      const isFilled = ch.length > 0;
      const isCursor = !isComplete && idx === activeIdx && !isFilled;

      slot.lip.clear();
      slot.box.clear();

      const w = 74;
      const h = 70;
      const r = 11;
      const lipH = 4;

      const borderCol = isFilled
        ? 0xF9A825
        : isCursor
          ? 0x1E88E5
          : 0xB0BEC5;
      const lipCol = isFilled
        ? 0xC17900
        : isCursor
          ? 0x0D47A1
          : 0x90A4AE;
      const fillCol = isFilled
        ? 0xFFF8E1
        : isCursor
          ? 0xE3F2FD
          : 0xF8FAFC;

      slot.lip.fillStyle(lipCol, 1);
      slot.lip.fillRoundedRect(-w / 2, -h / 2 + lipH, w, h, r);

      slot.box.fillStyle(fillCol, 1);
      slot.box.fillRoundedRect(-w / 2, -h / 2, w, h, r);
      slot.box.lineStyle(isFilled || isCursor ? 3 : 2.2, borderCol, 1);
      slot.box.strokeRoundedRect(-w / 2, -h / 2, w, h, r);

      slot.charText.setText(isFilled ? ch : isCursor ? '' : '•');
      slot.charText.setColor(isFilled ? UI_COLORS.inkDarkHex : '#CFD8DC');
      slot.charText.setFontSize(isFilled ? 36 : 24);
      slot.cursorBar.setVisible(isCursor);

      if (idx === popSlotIndex && isFilled) {
        this.scene.tweens.killTweensOf(slot.container);
        slot.container.setScale(1.13);
        this.scene.tweens.add({
          targets: slot.container,
          scaleX: 1,
          scaleY: 1,
          duration: 130,
          ease: 'Back.easeOut',
        });
      }
    });

    this.clearBtn.setEnabled(this.codeBuffer.length > 0);

    if (isComplete) {
      this.submitBtn.setLabel(`🔌 VÀO PHÒNG WT-${this.codeBuffer} NGAY!`);
      this.submitBtn.setFill(0x2E7D32, 0x388E3C, '#FFFFFF');
    } else {
      const remaining = ROOM_CODE_LENGTH - this.codeBuffer.length;
      this.submitBtn.setLabel(`🔌 NHẬP THÊM ${remaining} KÝ TỰ ĐỂ KẾT NỐI`);
      this.submitBtn.setFill(0x1E88E5, 0x2196F3, '#FFFFFF');
    }
  }

  private setHint(msg: string, color: string = UI_COLORS.inkMutedHex): void {
    if (!this.hintText?.active) return;
    this.hintText.setText(msg);
    this.hintText.setColor(color);
  }

  public pushKey(rawKey: string): void {
    if (this.closed) return;
    const prevLen = this.codeBuffer.length;
    const next = appendRoomCodeKey(this.codeBuffer, rawKey, this.keyHistory);
    if (next.code === this.codeBuffer && next.history === this.keyHistory) {
      if (prevLen >= ROOM_CODE_LENGTH) {
        this.setHint(
          `Đã đủ 4 ký tự (WT-${this.codeBuffer}) — bấm "VÀO PHÒNG" hoặc "⌫ XÓA" để sửa!`,
          '#E65100',
        );
      }
      return;
    }

    this.codeBuffer = next.code;
    this.keyHistory = next.history;
    this.onCodeChange?.(this.codeBuffer);

    const poppedIdx = Math.max(0, this.codeBuffer.length - 1);
    this.refreshVisualState(poppedIdx);

    if (this.codeBuffer.length >= ROOM_CODE_LENGTH) {
      this.setHint(
        `✓ Mã phòng WT-${this.codeBuffer} đã sẵn sàng — bấm nút xanh bên dưới để kết nối!`,
        '#1B5E20',
      );
    } else {
      this.setHint(
        'Chạm các phím bên dưới (hoặc gõ phím cứng) để nhập 4 ký tự sau WT-  •  Ví dụ: 4829',
        UI_COLORS.inkMutedHex,
      );
    }
  }

  public backspace(): void {
    if (this.closed || this.codeBuffer.length === 0) return;
    this.codeBuffer = this.codeBuffer.slice(0, -1);
    this.keyHistory = this.codeBuffer;
    this.onCodeChange?.(this.codeBuffer);
    this.refreshVisualState();
    this.setHint(
      'Chạm các phím bên dưới (hoặc gõ phím cứng) để nhập 4 ký tự sau WT-  •  Ví dụ: 4829',
      UI_COLORS.inkMutedHex,
    );
  }

  public clearAll(): void {
    if (this.closed || this.codeBuffer.length === 0) return;
    this.codeBuffer = '';
    this.keyHistory = '';
    this.onCodeChange?.('');
    this.refreshVisualState();
    this.setHint('Đã xóa mã nhập — hãy gõ 4 ký tự mã phòng mới!', UI_COLORS.inkMutedHex);
  }

  private applyPastedText(raw: string): void {
    const parsed = parsePastedRoomCode(raw);
    if (!parsed) {
      this.setHint('Bộ nhớ tạm không chứa mã phòng hợp lệ — hãy gõ 4 ký tự bên dưới!', '#C62828');
      return;
    }
    this.codeBuffer = parsed;
    this.keyHistory = parsed;
    this.onCodeChange?.(this.codeBuffer);
    this.refreshVisualState(this.codeBuffer.length - 1);
    this.setHint(`📋 Đã dán mã phòng WT-${this.codeBuffer}!`, '#0D47A1');
  }

  private async pasteFromClipboard(): Promise<void> {
    if (this.closed) return;
    try {
      if (!navigator?.clipboard?.readText) {
        this.setHint('Trình duyệt không cấp quyền đọc bộ nhớ — hãy chạm các phím bên dưới!', '#E65100');
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip) {
        this.setHint('Bộ nhớ tạm đang trống — hãy chạm các phím bên dưới để nhập mã!', '#E65100');
        return;
      }
      this.applyPastedText(clip);
    } catch {
      this.setHint('Trình duyệt chặn đọc bộ nhớ tạm — hãy chạm trực tiếp 4 ký tự trên bàn phím ảo!', '#E65100');
    }
  }

  public trySubmit(): void {
    if (this.closed) return;
    if (this.codeBuffer.length < ROOM_CODE_LENGTH) {
      this.setHint(
        `⚠ Vui lòng nhập đủ ${ROOM_CODE_LENGTH} ký tự mã phòng (ví dụ: 4829 cho phòng WT-4829)!`,
        '#C62828',
      );
      // Gentle shake feedback on incomplete submit
      this.scene.tweens.add({
        targets: this.slotVisuals.map((s) => s.container),
        x: '+=6',
        duration: 45,
        yoyo: true,
        repeat: 2,
        ease: 'Sine.easeInOut',
      });
      return;
    }
    const finalCode = this.codeBuffer;
    this.close(false);
    this.onSubmitCallback(finalCode);
  }

  private handleWindowPaste(e: ClipboardEvent): void {
    if (this.closed) return;
    const text = e.clipboardData?.getData('text');
    if (text) {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.applyPastedText(text);
    }
  }

  private handleWindowKeyDown(e: KeyboardEvent): void {
    if (this.closed) return;

    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.close();
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.backspace();
      return;
    }

    if (e.code === 'Delete') {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.clearAll();
      return;
    }

    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.trySubmit();
      return;
    }

    if (/^[a-zA-Z0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      audioManager.playUiClick(false);
      this.pushKey(e.key);
    }
  }

  public close(silent = false): void {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener('keydown', this.onWindowKeyDownBound, true);
    window.removeEventListener('paste', this.onWindowPasteBound, true);
    this.cursorPulseTween?.stop();
    this.cursorPulseTween = null;

    if (silent || !this.scene?.tweens) {
      this.container.destroy(true);
      if (!silent) this.onCloseCallback();
      return;
    }

    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      duration: 120,
      ease: 'Quad.easeIn',
      onComplete: () => {
        this.container.destroy(true);
        this.onCloseCallback();
      },
    });
  }
}
