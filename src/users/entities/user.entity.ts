import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';
import { Comment } from '../../comments/entities/comment.entity.js';
import { Rating } from '../../ratings/entities/rating.entity.js';
import { Booking } from '../../bookings/entities/booking.entity.js';
import { RefreshToken } from '../../auth/entities/refresh-token.entity.js';
import { Exclude } from 'class-transformer';

/** Foydalanuvchi rollari */
export enum UserRole {
  /** Oddiy foydalanuvchi */
  USER = 'user',
  /** Administrator - foydalanuvchilarni boshqarish huquqi */
  ADMIN = 'admin',
  /** Super administrator - barcha huquqlar */
  SUPERADMIN = 'superadmin',
}

/** OAuth provayder turlari */
export enum AuthProvider {
  LOCAL = 'local',
  GOOGLE = 'google',
  APPLE = 'apple',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  firstName: string;

  @Column({ length: 100 })
  lastName: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 32, unique: true, nullable: true })
  username: string;

  @Index({ unique: true })
  @Column({ unique: true })
  email: string;

  @Column({ type: 'varchar', nullable: true, length: 20 })
  phone: string;

  /** Parol — OAuth foydalanuvchilari uchun nullable */
  @Exclude()
  @Column({ nullable: true })
  password: string;

  /** OAuth provayder: local, google, apple */
  @Column({
    type: 'enum',
    enum: AuthProvider,
    default: AuthProvider.LOCAL,
  })
  provider: AuthProvider;

  /** OAuth provayder ID (Google sub, Apple sub) */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  providerId: string | null;

  /** Foydalanuvchi avatar URL (OAuth'dan keladi) */
  @Column({ type: 'varchar', nullable: true })
  avatarUrl: string | null;

  /** Foydalanuvchi roli: user, admin, superadmin */
  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.USER,
  })
  role: UserRole;

  /** Email tasdiqlangan yoki yo'q */
  @Column({ default: false })
  isEmailVerified: boolean;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => Stadium, (stadium) => stadium.owner)
  stadiums: Stadium[];

  @OneToMany(() => Comment, (comment) => comment.author)
  comments: Comment[];

  @OneToMany(() => Rating, (rating) => rating.user)
  ratings: Rating[];

  @OneToMany(() => Booking, (booking) => booking.user)
  bookings: Booking[];

  @OneToMany(() => RefreshToken, (token) => token.user)
  refreshTokens: RefreshToken[];
}
