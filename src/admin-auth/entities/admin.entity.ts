/**
 * ============================================================================
 * ADMIN ENTITY — Alohida Admin Jadvali (Login/Password)
 * ============================================================================
 *
 * Oddiy foydalanuvchilardan BUTUNLAY ALOHIDA jadval.
 * Telegram WebApp orqali emas — Login + Password orqali kiradi.
 *
 * Xavfsizlik:
 * - bcrypt (12 rounds) bilan parol hashing
 * - @Exclude() — parol hech qachon response'ga chiqmaydi
 * - failedLoginAttempts + lockUntil — brute force himoyasi
 * - lastLoginAt + lastLoginIp — audit trail
 *
 * Rollar:
 * - ROLE_SUPERADMIN — to'liq boshqaruv, boshqa adminlarni yaratish
 * - ROLE_MANAGER — faqat o'zi uchun belgilangan stadionlar
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  BeforeInsert,
  BeforeUpdate,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import * as bcrypt from 'bcrypt';

/** Admin rollari — User rollari bilan ARALASHMASLIGI kerak */
export enum AdminRole {
  /** To'liq boshqaruv — adminlarni yaratish/o'chirish, barcha stadionlar */
  ROLE_SUPERADMIN = 'ROLE_SUPERADMIN',
  /** Stadion menejeri — faqat belgilangan stadionlar */
  ROLE_MANAGER = 'ROLE_MANAGER',
}

/** Bcrypt rounds — 12 optimal (100ms hash vaqti) */
const BCRYPT_ROUNDS = 12;

/** Muvaffaqiyatsiz urinishlar limiti — lockout uchun */
const MAX_FAILED_ATTEMPTS = 5;

/** Lockout davomiyligi — 15 daqiqa (ms) */
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

@Entity('admins')
export class Admin {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Unique username — login uchun */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 50, unique: true })
  username: string;

  /** bcrypt hashed password — HECH QACHON response'ga chiqmaydi */
  @Exclude()
  @Column({ type: 'varchar', length: 255 })
  password: string;

  /** Admin nomi */
  @Column({ type: 'varchar', length: 100 })
  displayName: string;

  /** Admin roli */
  @Column({
    type: 'enum',
    enum: AdminRole,
    default: AdminRole.ROLE_MANAGER,
  })
  role: AdminRole;

  /**
   * Manager uchun — boshqara oladigan stadion ID'lari.
   * ROLE_SUPERADMIN uchun bo'sh (barcha stadionlarga kirishi mumkin).
   */
  @Column({ type: 'uuid', array: true, default: '{}' })
  managedStadiumIds: string[];

  /** Faollik holati — false = kirish bloklangan */
  @Column({ default: true })
  isActive: boolean;

  /** Muvaffaqiyatsiz login urinishlari soni */
  @Exclude()
  @Column({ type: 'int', default: 0 })
  failedLoginAttempts: number;

  /** Lockout tugash vaqti (null = qulflangan emas) */
  @Exclude()
  @Column({ type: 'timestamptz', nullable: true })
  lockUntil: Date | null;

  /** Oxirgi muvaffaqiyatli login vaqti */
  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** Oxirgi login IP manzili */
  @Column({ type: 'varchar', length: 45, nullable: true })
  lastLoginIp: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // ================================================================
  // LIFECYCLE HOOKS
  // ================================================================

  /** Flag — parol o'zgarganda hash qilish uchun */
  private _passwordChanged = false;

  /**
   * Parolni o'rnatish (hash qilinmagan).
   * save() chaqirilganda @BeforeInsert/@BeforeUpdate da hashlanadi.
   */
  setPassword(plainPassword: string): void {
    this.password = plainPassword;
    this._passwordChanged = true;
  }

  @BeforeInsert()
  async hashPasswordOnInsert(): Promise<void> {
    if (this.password && !this.password.startsWith('$2b$')) {
      this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
    }
  }

  @BeforeUpdate()
  async hashPasswordOnUpdate(): Promise<void> {
    if (
      this._passwordChanged &&
      this.password &&
      !this.password.startsWith('$2b$')
    ) {
      this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
      this._passwordChanged = false;
    }
  }

  // ================================================================
  // INSTANCE METHODS
  // ================================================================

  /** Parolni tekshirish (login uchun) */
  async validatePassword(plainPassword: string): Promise<boolean> {
    return bcrypt.compare(plainPassword, this.password);
  }

  /** Account qulflangan mi? */
  isLocked(): boolean {
    if (!this.lockUntil) return false;
    if (new Date() > this.lockUntil) {
      // Lock muddati o'tgan — avtomatik ochiladi
      return false;
    }
    return true;
  }

  /** Muvaffaqiyatsiz loginni qayd etish */
  recordFailedLogin(): void {
    this.failedLoginAttempts += 1;
    if (this.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      this.lockUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
    }
  }

  /** Muvaffaqiyatli loginni qayd etish */
  recordSuccessfulLogin(ipAddress?: string): void {
    this.failedLoginAttempts = 0;
    this.lockUntil = null;
    this.lastLoginAt = new Date();
    this.lastLoginIp = ipAddress?.substring(0, 45) || null;
  }

  /** Bu admin SUPERADMIN mi? */
  isSuperAdmin(): boolean {
    return this.role === AdminRole.ROLE_SUPERADMIN;
  }

  /** Bu admin berilgan stadionni boshqara oladimi? */
  canManageStadium(stadiumId: string): boolean {
    if (this.role === AdminRole.ROLE_SUPERADMIN) return true;
    return this.managedStadiumIds.includes(stadiumId);
  }
}
