import Phaser from 'phaser';
import { AssetFactory } from '../art/AssetFactory';
import {
  ALL_SKILL_IDS,
  BATTLE_MODE_DESCRIPTORS,
  DESIGN_HEIGHT,
  DESIGN_WIDTH,
  formatCrateSpawnIntervalLabel,
  formatWinningScoreLabel,
  getBattleModeDescriptor,
  getPaletteById,
  getTankSkinDescriptor,
  UI_COLORS,
} from '../config/constants';
import { audioManager } from '../managers/AudioManager';
import { mobileOrientationManager } from '../managers/MobileOrientationManager';
import { settingsManager } from '../managers/SettingsManager';
import { MAP_MODES } from '../maps/mapDefinitions';
import {
  peerMultiplayer,
  type LobbySharedState,
  type OnlineMatchConfig,
} from '../network/PeerMultiplayerManager';
import {
  appendRoomCodeKey,
  normalizeRoomCode,
  parsePastedRoomCode,
  ROOM_CODE_LENGTH,
} from '../network/roomCode';
import {
  animateStaggeredEntrance,
  createArcadeButton,
  drawMazeBackdrop,
  type ArcadeButtonHandle,
} from '../../ui/components/ArcadeWidgets';
import { createMobileFullscreenControls } from '../../ui/components/FullscreenPromptWidget';
import { MatchRulesModal } from '../../ui/components/MatchRulesModal';
import { RoomCodeKeyboardModal } from '../../ui/components/RoomCodeKeyboardModal';
import { TankGarageModal } from '../../ui/components/TankGarageModal';

interface OnlineLobbyInitData {
  autoJoinCode?: string;
}

export class OnlineLobbyScene extends Phaser.Scene {
  private autoJoinCode: string | null = null;
  private modeTab: 'host' | 'join' = 'host';
  private joinCodeBuffer = '';
  private joinKeyHistory = '';
  private isTypingCode = false;
  private copyToastTimer: Phaser.Time.TimerEvent | null = null;

  private hostTabBtn!: ArcadeButtonHandle;
  private joinTabBtn!: ArcadeButtonHandle;

  private roomPanelContainer!: Phaser.GameObjects.Container;
  private statusText!: Phaser.GameObjects.Text;
  private pingBadgeText!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;

  private activeRulesModal: MatchRulesModal | null = null;
  private activeGarageModal: TankGarageModal | null = null;
  private activeKeyboardModal: RoomCodeKeyboardModal | null = null;
  private unsubLobby: (() => void) | null = null;
  private unsubMatchStart: (() => void) | null = null;
  private onKeyDownBound!: (e: KeyboardEvent) => void;
  private onPasteBound!: (e: ClipboardEvent) => void;
  private previewSprites: Phaser.GameObjects.Image[] = [];

  constructor() {
    super('OnlineLobbyScene');
  }

  init(data?: OnlineLobbyInitData): void {
    this.autoJoinCode = data?.autoJoinCode ? normalizeRoomCode(data.autoJoinCode) : null;
  }

  create(): void {
    this.activeRulesModal = null;
    this.activeGarageModal = null;
    this.activeKeyboardModal = null;
    this.previewSprites = [];
    mobileOrientationManager.syncLayout();
    this.cameras.main.fadeIn(200, 238, 238, 236);

    drawMazeBackdrop(this, DESIGN_WIDTH, DESIGN_HEIGHT);
    const fsControls = createMobileFullscreenControls(this, {
      buttonY: 42,
      showRecommendationBanner: true,
      bannerY: 42,
    });

    const header = this.add
      .text(DESIGN_WIDTH / 2, 42, '🌐 SẢNH ĐẤU ONLINE 1VS1  •  KẾT NỐI MÃ PHÒNG P2P', {
        fontFamily: "'Segoe UI', 'Inter', sans-serif",
        fontSize: '27px',
        fontStyle: '900',
        color: UI_COLORS.inkDarkHex,
      })
      .setOrigin(0.5, 0.5);

    const subHeader = this.add
      .text(
        DESIGN_WIDTH / 2,
        74,
        'PeerJS Cloud + STUN Google/Cloudflare miễn phí • Vào thẳng bằng Mã Phòng 6 ký tự (WT-XXXX) hoặc Link Mời',
        {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '13px',
          fontStyle: '700',
          color: UI_COLORS.inkMutedHex,
        },
      )
      .setOrigin(0.5, 0.5);

    this.hostTabBtn = createArcadeButton(this, {
      x: DESIGN_WIDTH / 2 - 155,
      y: 118,
      width: 286,
      height: 44,
      label: '🏠 TẠO PHÒNG MỚI (CHỦ PHÒNG)',
      fontSize: 14.5,
      onClick: () => {
        if (this.hasOpenModal()) return;
        this.switchToHostTab();
      },
    });

    this.joinTabBtn = createArcadeButton(this, {
      x: DESIGN_WIDTH / 2 + 155,
      y: 118,
      width: 286,
      height: 44,
      label: '🔑 NHẬP MÃ VÀO PHÒNG (KHÁCH)',
      fontSize: 14.5,
      onClick: () => {
        if (this.hasOpenModal()) return;
        this.switchToJoinTab();
      },
    });

    this.roomPanelContainer = this.add.container(0, 0);

    this.pingBadgeText = this.add
      .text(mobileOrientationManager.getViewRight() - 32, 118, 'PING: -- ms', {
        fontFamily: "'Segoe UI', 'Inter', sans-serif",
        fontSize: '13.5px',
        fontStyle: '900',
        color: '#00695C',
        backgroundColor: '#E0F2F1',
        padding: { x: 10, y: 5 },
      })
      .setOrigin(1, 0.5);

    this.statusText = this.add
      .text(DESIGN_WIDTH / 2, 654, '', {
        fontFamily: "'Segoe UI', 'Inter', sans-serif",
        fontSize: '14.5px',
        fontStyle: '800',
        color: '#0D47A1',
      })
      .setOrigin(0.5, 0.5);

    this.toastText = this.add
      .text(DESIGN_WIDTH / 2, 674, '', {
        fontFamily: "'Segoe UI', 'Inter', sans-serif",
        fontSize: '13.5px',
        fontStyle: '800',
        color: '#2E7D32',
      })
      .setOrigin(0.5, 0.5);

    const backBtn = createArcadeButton(this, {
      x: 175,
      y: 712,
      width: 224,
      height: 48,
      label: '← RỜI PHÒNG / TRANG CHỦ',
      fontSize: 14.5,
      fillColor: UI_COLORS.cardBg,
      onClick: () => {
        if (this.hasOpenModal()) return;
        this.clearUrlRoomParam();
        peerMultiplayer.disconnect();
        this.scene.start('MenuScene');
      },
    });

    animateStaggeredEntrance(
      this,
      [header, subHeader, this.hostTabBtn.container, this.joinTabBtn.container, backBtn.container],
      12,
      24,
    );

    this.unsubLobby = peerMultiplayer.subscribeLobby((st) => {
      this.renderLobbyState(st);
    });

    this.unsubMatchStart = peerMultiplayer.subscribeMatchStart((cfg: OnlineMatchConfig) => {
      this.launchOnlineMatch(cfg);
    });

    // Expose programmatic helper for clean diagnostics & automated testing
    this.registerLobbyDiagnostics();

    // Auto-route based on ?room=XXXX or existing session
    if (this.autoJoinCode && this.autoJoinCode.length >= 4) {
      this.modeTab = 'join';
      this.joinCodeBuffer = this.autoJoinCode;
      this.isTypingCode = false;
      peerMultiplayer.joinRoom(this.autoJoinCode);
    } else if (peerMultiplayer.getRole() === 'guest') {
      this.modeTab = 'join';
      this.joinCodeBuffer = peerMultiplayer.getState().roomCode;
      this.renderLobbyState(peerMultiplayer.getState());
    } else if (peerMultiplayer.getRole() === 'host' && peerMultiplayer.getState().roomCode) {
      this.modeTab = 'host';
      this.renderLobbyState(peerMultiplayer.getState());
    } else {
      this.switchToHostTab();
    }

    this.onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
    this.onPasteBound = (e: ClipboardEvent) => this.handlePaste(e);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('paste', this.onPasteBound);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('keydown', this.onKeyDownBound);
      window.removeEventListener('paste', this.onPasteBound);
      fsControls.destroy();
      this.unsubLobby?.();
      this.unsubLobby = null;
      this.unsubMatchStart?.();
      this.unsubMatchStart = null;
      this.activeRulesModal?.close(true);
      this.activeRulesModal = null;
      this.activeGarageModal?.close(true);
      this.activeGarageModal = null;
      this.activeKeyboardModal?.close(true);
      this.activeKeyboardModal = null;
      if (this.copyToastTimer) {
        this.copyToastTimer.remove();
        this.copyToastTimer = null;
      }
    });
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    for (const sp of this.previewSprites) {
      if (sp.active) sp.rotation += dt * 0.65;
    }
  }

  private switchToHostTab(): void {
    this.modeTab = 'host';
    this.isTypingCode = false;
    audioManager.playUiClick(false);
    if (peerMultiplayer.getRole() !== 'host' || !peerMultiplayer.getState().roomCode) {
      peerMultiplayer.hostRoom();
    } else {
      this.renderLobbyState(peerMultiplayer.getState());
    }
  }

  private switchToJoinTab(): void {
    this.modeTab = 'join';
    this.isTypingCode = true;
    audioManager.playUiClick(false);
    if (peerMultiplayer.getRole() === 'host') {
      peerMultiplayer.disconnect(true);
    }
    this.renderLobbyState(peerMultiplayer.getState());
  }

  private renderLobbyState(st: LobbySharedState): void {
    const isHostTab = this.modeTab === 'host';
    this.hostTabBtn.setFill(
      isHostTab ? UI_COLORS.inkDark : UI_COLORS.cardBg,
      isHostTab ? 0x2c3036 : 0xf4f6f8,
      isHostTab ? '#FFFFFF' : UI_COLORS.inkDarkHex,
    );
    this.joinTabBtn.setFill(
      !isHostTab ? UI_COLORS.inkDark : UI_COLORS.cardBg,
      !isHostTab ? 0x2c3036 : 0xf4f6f8,
      !isHostTab ? '#FFFFFF' : UI_COLORS.inkDarkHex,
    );

    this.statusText.setText(st.statusMessage);
    this.statusText.setColor(
      st.status === 'error' ? '#C62828' : st.connected ? '#1B5E20' : '#0D47A1',
    );

    if (st.connected) {
      const pipeLbl = st.transport === 'webrtc' ? 'P2P STUN' : 'LAN/TAB';
      this.pingBadgeText.setText(`🟢 ${pipeLbl} • PING: ${st.pingMs} ms`);
    } else {
      this.pingBadgeText.setText('⚪ CHƯA KẾT NỐI');
    }

    this.roomPanelContainer.removeAll(true);
    this.previewSprites = [];

    // Left Control Card (`x = 285, y = 382`) — Room Code / Invite or Join Code Input
    this.buildRoomControlCard(285, 382, st);

    // Right Arena & Versus Card (`x = 875, y = 382`) — 4-Player Slots (XE 1..4) + Rules + Start/Ready
    this.buildVersusAndRulesCard(875, 382, st);
  }

  private buildRoomControlCard(cx: number, cy: number, st: LobbySharedState): void {
    const w = 430;
    const h = 472;
    const card = this.add.graphics();
    card.fillStyle(0x1d1f22, 0.12);
    card.fillRoundedRect(cx - w / 2 + 4, cy - h / 2 + 6, w, h, 14);
    card.fillStyle(UI_COLORS.cardBg, 1);
    card.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 14);
    card.lineStyle(2.8, UI_COLORS.inkDark, 1);
    card.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 14);
    this.roomPanelContainer.add(card);

    if (this.modeTab === 'host') {
      const title = this.add
        .text(cx, cy - h / 2 + 34, 'MÃ PHÒNG CỦA BẠN (2–4 XE)', {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '17px',
          fontStyle: '900',
          color: UI_COLORS.inkMutedHex,
        })
        .setOrigin(0.5, 0.5);

      const codeBox = this.add.graphics();
      codeBox.fillStyle(0xfff8e1, 1);
      codeBox.fillRoundedRect(cx - 186, cy - 148, 372, 86, 12);
      codeBox.lineStyle(3, 0xf9a825, 1);
      codeBox.strokeRoundedRect(cx - 186, cy - 148, 372, 86, 12);

      const codeTxt = this.add
        .text(cx, cy - 105, st.formattedCode, {
          fontFamily: "'Consolas', 'Segoe UI', monospace",
          fontSize: '44px',
          fontStyle: '900',
          color: UI_COLORS.inkDarkHex,
          letterSpacing: 3,
        })
        .setOrigin(0.5, 0.5);

      const copyCodeBtn = createArcadeButton(this, {
        x: cx - 134,
        y: cy - 22,
        width: 124,
        height: 44,
        label: '📋 CHÉP MÃ',
        fontSize: 12.5,
        fillColor: 0xe3f2fd,
        hoverColor: 0xbbdefb,
        textColor: '#0D47A1',
        onClick: () => {
          this.copyToClipboard(st.formattedCode, `Đã chép mã phòng ${st.formattedCode}!`);
        },
      });

      const copyLinkBtn = createArcadeButton(this, {
        x: cx,
        y: cy - 22,
        width: 128,
        height: 44,
        label: '🔗 CHÉP LINK',
        fontSize: 12.5,
        fillColor: 0xe8f5e9,
        hoverColor: 0xc8e6c9,
        textColor: '#1B5E20',
        onClick: () => {
          const link = peerMultiplayer.getInviteLink();
          this.copyToClipboard(link, 'Đã chép Link Mời vào bộ nhớ tạm! Gửi ngay cho bạn bè.');
        },
      });

      const quickShareBtn = createArcadeButton(this, {
        x: cx + 134,
        y: cy - 22,
        width: 124,
        height: 44,
        label: '📤 MỜI NHANH',
        fontSize: 12.5,
        fillColor: 0xfff3e0,
        hoverColor: 0xffe0b2,
        textColor: '#E65100',
        onClick: () => {
          const link = peerMultiplayer.getInviteLink();
          const nav = navigator as Navigator & {
            share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
          };
          if (typeof nav.share === 'function') {
            nav
              .share({
                title: `Đấu WindTank Trouble (${st.formattedCode})`,
                text: `Vào phòng ${st.formattedCode} bắn xe tăng WindTank cùng mình nhé!`,
                url: link,
              })
              .catch(() => {
                this.copyToClipboard(link, 'Đã chép Link Mời vào bộ nhớ tạm!');
              });
          } else {
            this.copyToClipboard(link, 'Đã chép Link Mời vào bộ nhớ tạm! Gửi ngay cho bạn bè.');
          }
        },
      });

      const regenBtn = createArcadeButton(this, {
        x: cx,
        y: cy + 38,
        width: 240,
        height: 38,
        label: '↻ ĐỔI MÃ PHÒNG KHÁC',
        fontSize: 13,
        fillColor: UI_COLORS.cardAltBg,
        onClick: () => {
          peerMultiplayer.hostRoom();
          this.showToast('Đã tạo mã phòng 6 ký tự mới!');
        },
      });

      const guideTxt = this.add
        .text(
          cx,
          cy + 134,
          'Cách mời bạn bè đấu 1vs1 miễn phí:\n' +
            '1. Bấm "MỜI NHANH" hoặc "CHÉP LINK" gửi qua Zalo / Discord / Messenger.\n' +
            '2. Bạn bè mở Link (hoặc nhập mã WT-XXXX) → bấm SẴN SÀNG.\n' +
            '3. Chủ Phòng tuỳ chỉnh Bản Đồ / Luật Chơi và bấm BẮT ĐẦU ĐẤU!',
          {
            fontFamily: "'Segoe UI', 'Inter', sans-serif",
            fontSize: '12.5px',
            fontStyle: '600',
            color: UI_COLORS.inkMutedHex,
            align: 'center',
            lineSpacing: 5,
            wordWrap: { width: 416 },
          },
        )
        .setOrigin(0.5, 0.5);

      this.roomPanelContainer.add([
        title,
        codeBox,
        codeTxt,
        copyCodeBtn.container,
        copyLinkBtn.container,
        quickShareBtn.container,
        regenBtn.container,
        guideTxt,
      ]);
    } else {
      const title = this.add
        .text(cx, cy - h / 2 + 34, 'NHẬP MÃ PHÒNG TỪ BẠN BÈ', {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '17px',
          fontStyle: '900',
          color: UI_COLORS.inkMutedHex,
        })
        .setOrigin(0.5, 0.5);

      const inputBoxGfx = this.add.graphics();
      inputBoxGfx.fillStyle(0x1d1f22, 0.14);
      inputBoxGfx.fillRoundedRect(cx - 184 + 3, cy - 148 + 4, 368, 78, 12);
      inputBoxGfx.fillStyle(this.joinCodeBuffer.length >= ROOM_CODE_LENGTH ? 0xfff8e1 : this.isTypingCode ? 0xfffde7 : 0xf4f6f8, 1);
      inputBoxGfx.fillRoundedRect(cx - 184, cy - 148, 368, 78, 12);
      inputBoxGfx.lineStyle(
        3,
        this.joinCodeBuffer.length >= ROOM_CODE_LENGTH
          ? 0xf9a825
          : this.isTypingCode
            ? 0x1e88e5
            : UI_COLORS.inkDark,
        1,
      );
      inputBoxGfx.strokeRoundedRect(cx - 184, cy - 148, 368, 78, 12);

      const inputHitZone = this.add
        .zone(cx, cy - 109, 368, 78)
        .setOrigin(0.5, 0.5)
        .setInteractive({ useHandCursor: true });

      inputHitZone.on('pointerdown', () => {
        audioManager.playUiClick(false);
        this.isTypingCode = true;
        this.openRoomCodeKeyboard();
      });

      const shownCode = this.joinCodeBuffer
        ? `WT-${this.joinCodeBuffer.padEnd(ROOM_CODE_LENGTH, '_')}`
        : 'WT-____';
      const inputTxt = this.add
        .text(cx, cy - 115, shownCode, {
          fontFamily: "'Consolas', 'Segoe UI', monospace",
          fontSize: '38px',
          fontStyle: '900',
          color: this.joinCodeBuffer ? UI_COLORS.inkDarkHex : '#90A4AE',
          letterSpacing: 3,
        })
        .setOrigin(0.5, 0.5);

      const inputSubHint = this.add
        .text(cx, cy - 82, '⌨ Chạm vào ô này để mở Bàn Phím Ảo nhập mã', {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '11px',
          fontStyle: '800',
          color: '#1E88E5',
        })
        .setOrigin(0.5, 0.5);

      const pasteBtn = createArcadeButton(this, {
        x: cx - 102,
        y: cy - 34,
        width: 168,
        height: 40,
        label: '📋 DÁN MÃ TỪ BỘ NHỚ',
        fontSize: 12.5,
        fillColor: UI_COLORS.cardAltBg,
        onClick: async () => {
          try {
            const clip = await navigator.clipboard.readText();
            if (clip) {
              const extracted = parsePastedRoomCode(clip);
              if (extracted) {
                this.joinCodeBuffer = extracted;
                this.joinKeyHistory = extracted;
                this.renderLobbyState(peerMultiplayer.getState());
                this.showToast(`📋 Đã dán mã phòng WT-${extracted}!`);
              } else {
                this.showToast('Bộ nhớ tạm không có mã hợp lệ — hãy mở Bàn Phím Ảo để nhập!');
              }
            }
          } catch {
            this.openRoomCodeKeyboard();
          }
        },
      });

      const clearBtn = createArcadeButton(this, {
        x: cx + 102,
        y: cy - 34,
        width: 168,
        height: 40,
        label: '⌫ XÓA MÃ NHẬP',
        fontSize: 12.5,
        fillColor: UI_COLORS.cardAltBg,
        onClick: () => {
          this.joinCodeBuffer = '';
          this.joinKeyHistory = '';
          this.isTypingCode = true;
          this.renderLobbyState(peerMultiplayer.getState());
        },
      });

      const connectBtn = createArcadeButton(this, {
        x: cx,
        y: cy + 28,
        width: 344,
        height: 48,
        lipHeight: 4,
        label: st.connected ? `✓ ĐÃ KẾT NỐI ${st.formattedCode}` : '🔌 KẾT NỐI VÀO PHÒNG NGAY',
        fontSize: 16,
        fillColor: st.connected ? 0x2e7d32 : 0x1e88e5,
        hoverColor: st.connected ? 0x388e3c : 0x2196f3,
        textColor: '#FFFFFF',
        onClick: () => {
          if (this.joinCodeBuffer.length < ROOM_CODE_LENGTH) {
            this.openRoomCodeKeyboard();
            return;
          }
          this.isTypingCode = false;
          peerMultiplayer.joinRoom(this.joinCodeBuffer);
        },
      });

      // In-game tactile arcade virtual keyboard launcher (works seamlessly in Fullscreen on Mobile & PC!)
      const mobilePromptBtn = createArcadeButton(this, {
        x: cx,
        y: cy + 88,
        width: 312,
        height: 40,
        lipHeight: 3,
        label: '⌨ MỞ BÀN PHÍM ẢO NHẬP MÃ PHÒNG',
        fontSize: 13,
        fillColor: 0xfff8e1,
        hoverColor: 0xffecb3,
        textColor: '#E65100',
        onClick: () => {
          this.openRoomCodeKeyboard();
        },
      });

      const tipTxt = this.add
        .text(
          cx,
          cy + 156,
          'Chạm ô mã hoặc bấm "MỞ BÀN PHÍM ẢO" để nhập 4 ký tự sau WT- ngay trong game\n(giữ nguyên Toàn Màn Hình & Xoay Ngang trên điện thoại, hoặc gõ phím cứng trực tiếp)!',
          {
            fontFamily: "'Segoe UI', 'Inter', sans-serif",
            fontSize: '12px',
            fontStyle: '600',
            color: UI_COLORS.inkMutedHex,
            align: 'center',
            lineSpacing: 5,
          },
        )
        .setOrigin(0.5, 0.5);

      this.roomPanelContainer.add([
        title,
        inputBoxGfx,
        inputTxt,
        inputSubHint,
        inputHitZone,
        pasteBtn.container,
        clearBtn.container,
        connectBtn.container,
        mobilePromptBtn.container,
        tipTxt,
      ]);
    }
  }

  private buildVersusAndRulesCard(cx: number, cy: number, st: LobbySharedState): void {
    const w = 684;
    const h = 492;
    const card = this.add.graphics();
    card.fillStyle(0x1d1f22, 0.12);
    card.fillRoundedRect(cx - w / 2 + 4, cy - h / 2 + 6, w, h, 14);
    card.fillStyle(UI_COLORS.cardBg, 1);
    card.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 14);
    card.lineStyle(2.8, UI_COLORS.inkDark, 1);
    card.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 14);
    this.roomPanelContainer.add(card);

    // 4-Player Online + AI Bot Fill Slots (`XE 1..XE 4`) — enlarged & spacious
    const slotSpacing = 162;
    const startSlotX = cx - slotSpacing * 1.5;
    for (let i = 0; i < 4; i++) {
      this.buildPlayerSlotBox(startSlotX + i * slotSpacing, cy - 128, i as 0 | 1 | 2 | 3, st);
    }

    const mapDesc = MAP_MODES.find((m) => m.id === st.mapMode) ?? MAP_MODES[0];
    const activeBattleMode = st.battleMode ?? 'classic';
    const bModeDesc = getBattleModeDescriptor(activeBattleMode);
    const tntOpt = st.tntBarrelsOption ?? 'auto';
    const maxHp = st.maxArmorHp ?? 100;
    const tntActive = tntOpt === 'on' || (tntOpt === 'auto' && bModeDesc.defaultTntBarrels);

    if (this.modeTab === 'host') {
      const modeTitle = this.add
        .text(cx, cy - 8, 'CHỌN CHẾ ĐỘ ĐẤU ONLINE (CHỦ PHÒNG):', {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '12px',
          fontStyle: '900',
          color: UI_COLORS.inkMutedHex,
        })
        .setOrigin(0.5, 0.5);
      this.roomPanelContainer.add(modeTitle);

      // 4 Direct Clickable Battle Mode Pills for Host (`☀️ Cổ Điển`, `🛡️ Giáp+TNT`, `🔦 Bóng Tối`, `⚡ Tử Chiến`)
      const pillLabels: Record<string, string> = {
        classic: '☀️ CỔ ĐIỂN',
        armored_tnt: '🛡️ GIÁP+TNT',
        night_ops: '🔦 BÓNG TỐI',
        night_armored: '⚡ TỬ CHIẾN',
      };
      const pillW = 116;
      const pillGap = 7;
      const startX =
        cx -
        ((BATTLE_MODE_DESCRIPTORS.length * pillW +
          (BATTLE_MODE_DESCRIPTORS.length - 1) * pillGap) /
          2) +
        pillW / 2;

      BATTLE_MODE_DESCRIPTORS.forEach((desc, idx) => {
        const selected = desc.id === activeBattleMode;
        const btn = createArcadeButton(this, {
          x: startX + idx * (pillW + pillGap),
          y: cy + 24,
          width: pillW,
          height: 36,
          lipHeight: 2.5,
          label: pillLabels[desc.id] ?? desc.shortBadge,
          fontSize: 11.5,
          fillColor: selected ? desc.accentColor : UI_COLORS.cardAltBg,
          hoverColor: selected ? desc.accentColor : 0xdce2ea,
          textColor: selected ? '#FFFFFF' : UI_COLORS.inkDarkHex,
          onClick: () => {
            settingsManager.setBattleMode(desc.id);
            peerMultiplayer.syncHostSettingsFromManager();
          },
        });
        this.roomPanelContainer.add(btn.container);
      });

      // Quick TNT, Armor HP & Fair-Play Skin Sub-Modifier Row (`y = cy + 68`)
      const tntBtn = createArcadeButton(this, {
        x: cx - 160,
        y: cy + 68,
        width: 154,
        height: 34,
        lipHeight: 2.5,
        label: tntOpt === 'off' ? '🧨 TNT: TẮT' : '🧨 TNT: BẬT',
        fontSize: 11,
        fillColor: tntActive ? 0xfff3e0 : UI_COLORS.cardAltBg,
        hoverColor: tntActive ? 0xffe0b2 : 0xdce2ea,
        textColor: tntActive ? '#BF360C' : UI_COLORS.inkMutedHex,
        onClick: () => {
          settingsManager.cycleTntBarrelsOption();
          peerMultiplayer.syncHostSettingsFromManager();
        },
      });

      const hpBtn = createArcadeButton(this, {
        x: cx,
        y: cy + 68,
        width: 154,
        height: 34,
        lipHeight: 2.5,
        label: bModeDesc.hasArmorHp ? `❤️ GIÁP: ${maxHp}HP` : '⚡ 1 VIÊN HẠ',
        fontSize: 11,
        fillColor: bModeDesc.hasArmorHp ? 0xe8f5e9 : UI_COLORS.cardAltBg,
        hoverColor: bModeDesc.hasArmorHp ? 0xc8e6c9 : 0xdce2ea,
        textColor: bModeDesc.hasArmorHp ? '#1B5E20' : UI_COLORS.inkDarkHex,
        onClick: () => {
          if (bModeDesc.hasArmorHp) {
            settingsManager.cycleMaxArmorHp();
          } else {
            settingsManager.setBattleMode(
              activeBattleMode === 'night_ops' ? 'night_armored' : 'armored_tnt',
            );
          }
          peerMultiplayer.syncHostSettingsFromManager();
        },
      });

      const skinRuleBtn = createArcadeButton(this, {
        x: cx + 160,
        y: cy + 68,
        width: 154,
        height: 34,
        lipHeight: 2.5,
        label: st.skinStatsEnabled ? '⚡ SKIN: THỰC CHIẾN' : '🎨 SKIN: CHUẨN 100%',
        fontSize: 10.5,
        fillColor: st.skinStatsEnabled ? 0xe8f5e9 : 0xe3f2fd,
        hoverColor: st.skinStatsEnabled ? 0xc8e6c9 : 0xbbdefb,
        textColor: st.skinStatsEnabled ? '#1B5E20' : '#0D47A1',
        onClick: () => {
          settingsManager.toggleSkinStatsEnabled();
          peerMultiplayer.syncHostSettingsFromManager();
        },
      });

      const rulesSummaryTxt = this.add
        .text(
          cx,
          cy + 108,
          `MAP: ${mapDesc.label.toUpperCase()}  •  ${formatWinningScoreLabel(
            st.winningScore,
            true,
          )}  •  ${formatCrateSpawnIntervalLabel(st.powerUpSpawnIntervalSec, true)}  •  KỸ NĂNG: ${
            st.enabledSkills.length
          }/${ALL_SKILL_IDS.length}`,
          {
            fontFamily: "'Segoe UI', 'Inter', sans-serif",
            fontSize: '11.5px',
            fontStyle: '800',
            color: UI_COLORS.inkMutedHex,
            align: 'center',
            wordWrap: { width: 492 },
          },
        )
        .setOrigin(0.5, 0.5);

      const editRulesBtn = createArcadeButton(this, {
        x: cx - 130,
        y: cy + 162,
        width: 204,
        height: 50,
        label: '⚙ CHỈNH LUẬT & MAP',
        fontSize: 14,
        fillColor: 0xe3f2fd,
        hoverColor: 0xbbdefb,
        textColor: '#0D47A1',
        onClick: () => {
          if (this.hasOpenModal()) return;
          this.activeRulesModal = new MatchRulesModal(this, {
            inMatch: false,
            onRulesChanged: () => peerMultiplayer.syncHostSettingsFromManager(),
            onClose: () => {
              this.activeRulesModal = null;
              peerMultiplayer.syncHostSettingsFromManager();
            },
          });
        },
      });

      const canStart = peerMultiplayer.canHostStartMatch();
      const activeCount = peerMultiplayer.getActiveMatchPlayerCount();
      const startMatchBtn = createArcadeButton(this, {
        x: cx + 110,
        y: cy + 162,
        width: 252,
        height: 50,
        lipHeight: 4.5,
        label: canStart
          ? `BẮT ĐẦU ĐẤU (${activeCount} XE) →`
          : st.connected
            ? 'CHỜ KHÁCH SẴN SÀNG…'
            : 'CHỜ ĐỐI THỦ HOẶC THÊM BOT…',
        fontSize: 14.5,
        fillColor: canStart ? 0x43a047 : 0xb0bec5,
        hoverColor: canStart ? 0x4caf50 : 0xb0bec5,
        textColor: '#FFFFFF',
        onClick: () => {
          if (!canStart) {
            this.showToast('Cần ít nhất 2 xe (Khách sẵn sàng hoặc thêm Bot AI) để bắt đầu!');
            return;
          }
          peerMultiplayer.hostStartMatch();
        },
      });

      this.roomPanelContainer.add([
        tntBtn.container,
        hpBtn.container,
        skinRuleBtn.container,
        rulesSummaryTxt,
        editRulesBtn.container,
        startMatchBtn.container,
      ]);
    } else {
      // Guest view: clear live-synced Battle Mode + Rules Banner chosen by Host
      const rulesSummaryBox = this.add.graphics();
      rulesSummaryBox.fillStyle(bModeDesc.bgTint, 1);
      rulesSummaryBox.fillRoundedRect(cx - 238, cy + 4, 476, 108, 10);
      rulesSummaryBox.lineStyle(2.2, bModeDesc.accentColor, 0.9);
      rulesSummaryBox.strokeRoundedRect(cx - 238, cy + 4, 476, 108, 10);

      const guestModeTitle = this.add
        .text(
          cx,
          cy + 28,
          `CHẾ ĐỘ CHỦ PHÒNG CHỌN: ${bModeDesc.shortBadge}`,
          {
            fontFamily: "'Segoe UI', 'Inter', sans-serif",
            fontSize: '14.5px',
            fontStyle: '900',
            color: bModeDesc.accentHex,
          },
        )
        .setOrigin(0.5, 0.5);

      const guestSubCopy =
        `${bModeDesc.hasArmorHp ? `Giáp ${maxHp} HP` : '1 Viên Hạ Ngay'}  •  ` +
        `${st.skinStatsEnabled ? 'Skin: Thực Chiến' : 'Skin: Chuẩn 100%'}  •  MAP: ${mapDesc.label.toUpperCase()}\n` +
        `${formatWinningScoreLabel(st.winningScore, true)}  •  ${formatCrateSpawnIntervalLabel(
          st.powerUpSpawnIntervalSec,
          true,
        )}  •  KỸ NĂNG: ${st.enabledSkills.length}/${ALL_SKILL_IDS.length}`;

      const rulesSummaryTxt = this.add
        .text(cx, cy + 72, guestSubCopy, {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '12.5px',
          fontStyle: '800',
          color: UI_COLORS.inkDarkHex,
          align: 'center',
          lineSpacing: 5,
        })
        .setOrigin(0.5, 0.5);

      const readyBtn = createArcadeButton(this, {
        x: cx,
        y: cy + 162,
        width: 368,
        height: 52,
        lipHeight: 4.5,
        label: !st.connected
          ? 'KẾT NỐI PHÒNG ĐỂ SẴN SÀNG'
          : st.guestReady
            ? '✓ ĐÃ SẴN SÀNG (CHỜ CHỦ PHÒNG BẮT ĐẦU)'
            : '⚡ BẤM SẴN SÀNG CHIẾN ĐẤU!',
        fontSize: 15,
        fillColor: !st.connected ? 0xb0bec5 : st.guestReady ? 0x2e7d32 : 0xf9a825,
        hoverColor: !st.connected ? 0xb0bec5 : st.guestReady ? 0x388e3c : 0xfbc02d,
        textColor: !st.connected || st.guestReady ? '#FFFFFF' : UI_COLORS.inkDarkHex,
        onClick: () => {
          if (!st.connected) {
            this.showToast('Vui lòng kết nối vào mã phòng trước!');
            return;
          }
          peerMultiplayer.toggleGuestReady();
        },
      });
      this.roomPanelContainer.add([
        rulesSummaryBox,
        guestModeTitle,
        rulesSummaryTxt,
        readyBtn.container,
      ]);
    }
  }

  private buildPlayerSlotBox(
    sx: number,
    sy: number,
    slotIndex: 0 | 1 | 2 | 3,
    st: LobbySharedState,
  ): void {
    const bw = 152;
    const bh = 208;
    const slotState = st.slots[slotIndex];
    const isHostSlot = slotIndex === 0;
    const isHuman = isHostSlot
      ? st.role === 'host' || st.connected
      : slotState?.kind === 'human' && (slotState.connected || st.connected);
    const isAI = !isHostSlot && slotState?.kind === 'ai';
    const occupied = isHuman || isAI;
    const colorId =
      slotState?.colorId ?? (isHostSlot ? st.hostColorId : st.guestColorId);
    const pal = getPaletteById(colorId);

    const g = this.add.graphics();
    g.fillStyle(occupied ? 0xffffff : 0xedeff2, 1);
    g.fillRoundedRect(sx - bw / 2, sy - bh / 2, bw, bh, 12);
    g.fillStyle(occupied ? pal.primary : 0x90a4ae, 1);
    g.fillRoundedRect(sx - bw / 2, sy - bh / 2, bw, 34, { tl: 12, tr: 12, bl: 0, br: 0 });
    g.lineStyle(2.4, UI_COLORS.inkDark, 1);
    g.strokeRoundedRect(sx - bw / 2, sy - bh / 2, bw, bh, 12);

    const titleCopy = isHostSlot
      ? 'XE 1 • HOST'
      : isAI
        ? `XE ${slotIndex + 1} • BOT`
        : isHuman
          ? `XE ${slotIndex + 1} • KHÁCH`
          : `XE ${slotIndex + 1}`;
    const hdr = this.add
      .text(sx, sy - bh / 2 + 17, titleCopy, {
        fontFamily: "'Segoe UI', 'Inter', sans-serif",
        fontSize: '12.5px',
        fontStyle: '900',
        color: '#FFFFFF',
      })
      .setOrigin(0.5, 0.5);

    this.roomPanelContainer.add([g, hdr]);

    if (occupied) {
      const slotSkinId =
        slotState?.skinId ?? (isHostSlot ? st.hostSkinId : st.guestSkinId);
      const skinDesc = getTankSkinDescriptor(slotSkinId);
      const texKey = AssetFactory.ensureTankTexture(this, pal.id, slotSkinId, null, 0, false);

      const ring = this.add
        .circle(sx, sy - 28, 28, 0xf3f4f6, 1)
        .setStrokeStyle(2.2, pal.primary, 0.75);
      const sp = this.add
        .image(sx, sy - 28, texKey)
        .setScale(0.95)
        .setRotation(isHostSlot ? -Math.PI / 4 : (Math.PI * 3) / 4);
      this.previewSprites.push(sp);
      this.roomPanelContainer.add([ring, sp]);

      const isMyLocalSlot =
        (isHostSlot && this.modeTab === 'host') ||
        (!isHostSlot && this.modeTab === 'join' && st.connected && st.localSlotIndex === slotIndex);

      if (isMyLocalSlot) {
        const slotTag: 'host' | 'guest' = isHostSlot ? 'host' : 'guest';
        const colBtn = createArcadeButton(this, {
          x: sx,
          y: sy + 20,
          width: 136,
          height: 26,
          lipHeight: 2,
          label: `◀ ${pal.name.toUpperCase()} ▶`,
          fontSize: 10.5,
          fillColor: UI_COLORS.cardAltBg,
          onClick: () => peerMultiplayer.cycleLobbyTankColor(slotTag),
        });
        const skinBtn = createArcadeButton(this, {
          x: sx,
          y: sy + 50,
          width: 136,
          height: 26,
          lipHeight: 2,
          label: `🛡️ ${skinDesc.shortName.toUpperCase()}`,
          fontSize: 10.5,
          fillColor: 0xfff8e1,
          hoverColor: 0xffecb3,
          textColor: '#E65100',
          onClick: () => {
            if (this.hasOpenModal()) return;
            this.activeGarageModal = new TankGarageModal(this, {
              initialPlayerIndex: 0,
              lockSlotSelection: true,
              onUpdated: () => peerMultiplayer.syncLobbyTankSkinFromWallet(),
              onClose: () => {
                this.activeGarageModal = null;
                peerMultiplayer.syncLobbyTankSkinFromWallet();
              },
            });
          },
        });
        this.roomPanelContainer.add([colBtn.container, skinBtn.container]);
      } else if (isAI && this.modeTab === 'host') {
        const diffLabels: Record<string, string> = {
          easy: 'AI: DỄ',
          normal: 'AI: THƯỜNG',
          hard: 'AI: KHÓ',
          super_hard: 'AI: S.KHÓ',
        };
        const diffBtn = createArcadeButton(this, {
          x: sx,
          y: sy + 20,
          width: 136,
          height: 26,
          lipHeight: 2,
          label: diffLabels[slotState?.aiDifficulty ?? 'normal'] ?? 'AI: THƯỜNG',
          fontSize: 10.5,
          fillColor: 0xe3f2fd,
          hoverColor: 0xbbdefb,
          textColor: '#0D47A1',
          onClick: () => peerMultiplayer.cycleSlotAIDifficulty(slotIndex as 1 | 2 | 3),
        });
        const removeBotBtn = createArcadeButton(this, {
          x: sx,
          y: sy + 50,
          width: 136,
          height: 26,
          lipHeight: 2,
          label: '✕ TẮT BOT',
          fontSize: 10.5,
          fillColor: 0xffebee,
          hoverColor: 0xffcdd2,
          textColor: '#C62828',
          onClick: () => peerMultiplayer.toggleSlotAI(slotIndex as 1 | 2 | 3),
        });
        this.roomPanelContainer.add([diffBtn.container, removeBotBtn.container]);
      } else {
        const colLbl = this.add
          .text(sx, sy + 35, `${pal.name.toUpperCase()}\n${skinDesc.shortName.toUpperCase()}`, {
            fontFamily: "'Segoe UI', 'Inter', sans-serif",
            fontSize: '11px',
            fontStyle: '800',
            color: pal.primaryHex,
            align: 'center',
            lineSpacing: 4,
          })
          .setOrigin(0.5, 0.5);
        this.roomPanelContainer.add(colLbl);
      }

      const ready = Boolean(slotState?.ready);
      const badgeCopy = isHostSlot
        ? '👑 CHỦ PHÒNG'
        : isAI
          ? '🤖 BOT SẴN SÀNG'
          : ready
            ? '✓ SẴN SÀNG'
            : '⏳ CHUẨN BỊ';
      const badgeColor = isHostSlot
        ? '#0D47A1'
        : isAI || ready
          ? '#1B5E20'
          : '#E65100';
      const badge = this.add
        .text(sx, sy + 82, badgeCopy, {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '11px',
          fontStyle: '900',
          color: badgeColor,
        })
        .setOrigin(0.5, 0.5);
      this.roomPanelContainer.add(badge);
    } else {
      const waitLbl = this.add
        .text(sx, sy - 14, 'ĐANG TRỐNG\n(Chờ người vào)', {
          fontFamily: "'Segoe UI', 'Inter', sans-serif",
          fontSize: '11.5px',
          fontStyle: '700',
          color: '#78909C',
          align: 'center',
          lineSpacing: 4,
        })
        .setOrigin(0.5, 0.5);
      this.roomPanelContainer.add(waitLbl);

      if (this.modeTab === 'host' && slotIndex > 0) {
        const addBotBtn = createArcadeButton(this, {
          x: sx,
          y: sy + 46,
          width: 132,
          height: 32,
          lipHeight: 2.5,
          label: '+ THÊM BOT',
          fontSize: 11.5,
          fillColor: 0xe8f5e9,
          hoverColor: 0xc8e6c9,
          textColor: '#1B5E20',
          onClick: () => peerMultiplayer.toggleSlotAI(slotIndex as 1 | 2 | 3),
        });
        this.roomPanelContainer.add(addBotBtn.container);
      }
    }
  }

  private launchOnlineMatch(cfg: OnlineMatchConfig): void {
    this.clearUrlRoomParam();
    this.scene.start('GameScene', {
      freshMatch: true,
      seed: cfg.matchSeed,
      onlineMatch: cfg,
    });
  }

  private clearUrlRoomParam(): void {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignore history API restrictions
    }
  }

  private copyToClipboard(text: string, successToast: string): void {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => this.showToast(successToast))
        .catch(() => this.showToast(`Mã mời: ${text}`));
    } else {
      this.showToast(`Mã mời: ${text}`);
    }
  }

  private showToast(msg: string): void {
    this.toastText.setText(msg);
    if (this.copyToastTimer) {
      this.copyToastTimer.remove();
    }
    this.copyToastTimer = this.time.delayedCall(3400, () => {
      if (this.toastText?.active) this.toastText.setText('');
    });
  }

  private hasOpenModal(): boolean {
    return Boolean(this.activeRulesModal || this.activeGarageModal || this.activeKeyboardModal);
  }

  private openRoomCodeKeyboard(): void {
    if (this.hasOpenModal()) return;
    if (this.modeTab !== 'join') {
      this.switchToJoinTab();
    }
    this.activeKeyboardModal = new RoomCodeKeyboardModal(this, {
      initialCode: this.joinCodeBuffer,
      onCodeChange: (code) => {
        this.joinCodeBuffer = code;
        this.joinKeyHistory = code;
        this.renderLobbyState(peerMultiplayer.getState());
      },
      onSubmit: (finalCode) => {
        this.activeKeyboardModal = null;
        this.joinCodeBuffer = finalCode;
        this.joinKeyHistory = finalCode;
        this.isTypingCode = false;
        peerMultiplayer.joinRoom(finalCode);
      },
      onClose: () => {
        this.activeKeyboardModal = null;
        this.renderLobbyState(peerMultiplayer.getState());
      },
    });
  }

  private handlePaste(e: ClipboardEvent): void {
    if (this.hasOpenModal() || this.modeTab !== 'join') return;
    const raw = e.clipboardData?.getData('text');
    if (!raw) return;
    const parsed = parsePastedRoomCode(raw);
    if (parsed) {
      e.preventDefault();
      this.joinCodeBuffer = parsed;
      this.joinKeyHistory = parsed;
      this.renderLobbyState(peerMultiplayer.getState());
      this.showToast(`📋 Đã dán mã phòng WT-${parsed}!`);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.hasOpenModal()) return;

    if (e.code === 'Escape' && !e.repeat) {
      this.clearUrlRoomParam();
      peerMultiplayer.disconnect();
      this.scene.start('MenuScene');
      return;
    }

    if (this.modeTab === 'join') {
      if (e.key === 'Backspace') {
        e.preventDefault();
        this.joinCodeBuffer = this.joinCodeBuffer.slice(0, -1);
        this.joinKeyHistory = this.joinCodeBuffer;
        this.renderLobbyState(peerMultiplayer.getState());
        return;
      }
      if (e.code === 'Enter' && !e.repeat) {
        if (peerMultiplayer.isActive()) {
          peerMultiplayer.toggleGuestReady();
        } else if (this.joinCodeBuffer.length >= ROOM_CODE_LENGTH) {
          peerMultiplayer.joinRoom(this.joinCodeBuffer);
        } else {
          this.openRoomCodeKeyboard();
        }
        return;
      }
      if (/^[a-zA-Z0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
        const next = appendRoomCodeKey(this.joinCodeBuffer, e.key, this.joinKeyHistory);
        this.joinCodeBuffer = next.code;
        this.joinKeyHistory = next.history;
        this.renderLobbyState(peerMultiplayer.getState());
      }
    } else if (this.modeTab === 'host' && e.code === 'Enter' && !e.repeat) {
      const st = peerMultiplayer.getState();
      if (st.connected && st.guestReady) {
        peerMultiplayer.hostStartMatch();
      }
    }
  }

  private registerLobbyDiagnostics(): void {
    (
      window as unknown as {
        __PHASER_ONLINE_LOBBY__?: {
          getState: () => Readonly<LobbySharedState>;
          hostRoom: (code?: string) => void;
          joinRoom: (code: string) => void;
          openKeyboard: () => void;
          isKeyboardOpen: () => boolean;
          toggleGuestReady: () => void;
          hostStartMatch: (seed?: number) => OnlineMatchConfig | null;
        };
      }
    ).__PHASER_ONLINE_LOBBY__ = {
      getState: () => peerMultiplayer.getState(),
      hostRoom: (code?: string) => {
        this.modeTab = 'host';
        peerMultiplayer.hostRoom(code);
      },
      joinRoom: (code: string) => {
        this.modeTab = 'join';
        const clean = parsePastedRoomCode(code);
        this.joinCodeBuffer = clean;
        this.joinKeyHistory = clean;
        peerMultiplayer.joinRoom(clean);
      },
      openKeyboard: () => {
        this.openRoomCodeKeyboard();
      },
      isKeyboardOpen: () => Boolean(this.activeKeyboardModal),
      toggleGuestReady: () => peerMultiplayer.toggleGuestReady(),
      hostStartMatch: (seed?: number) => peerMultiplayer.hostStartMatch(seed),
    };
  }
}
