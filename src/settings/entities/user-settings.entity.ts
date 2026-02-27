/**
 * ============================================================================
 * USER SETTINGS ENTITY — Foydalanuvchi sozlamalari
 * ============================================================================
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

export enum AppLanguage {
  UZ = 'uz',
  RU = 'ru',
  EN = 'en',
}

export enum AppTheme {
  LIGHT = 'light',
  DARK = 'dark',
  SYSTEM = 'system',
}

/**
 * Bildirishnoma sozlamalari — JSONB.
 */
export interface NotificationPreferences {
  /** Push bildirishnomalar */
  pushEnabled: boolean;
  /** Email bildirishnomalar */
  emailEnabled: boolean;
  /** Bron holati o'zgarganda */
  bookingUpdates: boolean;
  /** Yangi izoh/baho kelganda (stadion egasi uchun) */
  stadiumActivity: boolean;
  /** Promosyonlar va takliflar */
  promotions: boolean;
  /** Chat xabarlari */
  chatMessages: boolean;
}

const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  pushEnabled: true,
  emailEnabled: true,
  bookingUpdates: true,
  stadiumActivity: true,
  promotions: false,
  chatMessages: true,
};

@Entity('user_settings')
export class UserSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index({ unique: true })
  @Column()
  userId: string;

  // ================================================================
  // TIL VA TEMA
  // ================================================================

  @Column({
    type: 'enum',
    enum: AppLanguage,
    default: AppLanguage.UZ,
  })
  language: AppLanguage;

  @Column({
    type: 'enum',
    enum: AppTheme,
    default: AppTheme.SYSTEM,
  })
  theme: AppTheme;

  // ================================================================
  // BILDIRISHNOMALAR
  // ================================================================

  @Column({
    type: 'jsonb',
    default: DEFAULT_NOTIFICATIONS,
  })
  notifications: NotificationPreferences;

  // ================================================================
  // TIMESTAMPS
  // ================================================================

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
