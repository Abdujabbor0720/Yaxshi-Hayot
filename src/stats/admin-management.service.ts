/**
 * ============================================================================
 * ADMIN MANAGEMENT SERVICE — Superadmin Admin Boshqaruvi
 * ============================================================================
 *
 * Superadmin imkoniyatlari:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. Admin YARATISH (create) — yangi admin qo'shish            │
 * │  2. Admin YANGILASH (update) — ism, familiya, telefon          │
 * │  3. Admin O'CHIRISH yo'q! Faqat admin rolini o'chirish         │
 * │     → isAdminEnabled=false → role='user' (foydalanuvchi qoladi)│
 * │  4. Admin yoqish → isAdminEnabled=true → role='admin'          │
 * │  5. Admin ro'yxati — barcha adminlar                           │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * MUHIM: Superadmin HECH QACHON o'chirilmaydi va rolini o'zgartib bo'lmaydi.
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../users/entities/user.entity.js';
import { CreateAdminDto, UpdateAdminDto, ToggleAdminFeatureDto } from './dto/index.js';

@Injectable()
export class AdminManagementService {
  private readonly logger = new Logger(AdminManagementService.name);
  private readonly SALT_ROUNDS = 12;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  // ================================================================
  // ADMIN RO'YXATI
  // ================================================================

  /**
   * Barcha adminlar ro'yxati (admin + superadmin).
   * Nozik ma'lumotlar (parol) yashirilgan.
   */
  async getAllAdmins(): Promise<any[]> {
    const admins = await this.userRepository.find({
      where: { role: In([UserRole.ADMIN, UserRole.SUPERADMIN]) },
      select: [
        'id', 'firstName', 'lastName', 'email', 'username',
        'phone', 'role', 'isActive', 'isEmailVerified',
        'createdAt', 'updatedAt',
      ],
      order: { role: 'ASC', createdAt: 'ASC' },
    });

    return admins.map(admin => ({
      ...admin,
      isSuperadmin: admin.role === UserRole.SUPERADMIN,
      canBeModified: admin.role !== UserRole.SUPERADMIN,
    }));
  }

  // ================================================================
  // ADMIN YARATISH
  // ================================================================

  /**
   * Yangi admin yaratish.
   * Superadmin tomonidan chaqiriladi.
   * Agar email allaqachon mavjud bo'lsa — xatolik.
   */
  async createAdmin(dto: CreateAdminDto): Promise<any> {
    // Email tekshiruvi
    const existing = await this.userRepository.findOne({
      where: { email: dto.email },
    });

    if (existing) {
      throw new ConflictException(
        `${dto.email} emaili allaqachon tizimda mavjud`,
      );
    }

    const hashedPassword = await bcrypt.hash(dto.password, this.SALT_ROUNDS);

    const admin = this.userRepository.create({
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email,
      password: hashedPassword,
      phone: dto.phone || undefined,
      role: UserRole.ADMIN,
      isEmailVerified: true, // Admin yaratilganda avtomatik tasdiqlangan
      isActive: true,
    });

    const saved = await this.userRepository.save(admin);

    this.logger.log(`✅ Yangi admin yaratildi: ${saved.email} (ID: ${saved.id})`);

    return {
      message: 'Admin muvaffaqiyatli yaratildi',
      admin: {
        id: saved.id,
        firstName: saved.firstName,
        lastName: saved.lastName,
        email: saved.email,
        role: saved.role,
        isActive: saved.isActive,
        createdAt: saved.createdAt,
      },
    };
  }

  // ================================================================
  // ADMIN YANGILASH
  // ================================================================

  /**
   * Admin ma'lumotlarini yangilash.
   * Superadmin o'zini yoki boshqa adminni yangilashi mumkin.
   * LEKIN: Superadmin rolini o'zgartirib bo'LMAYDI.
   */
  async updateAdmin(adminId: string, dto: UpdateAdminDto): Promise<any> {
    const admin = await this.userRepository.findOne({
      where: {
        id: adminId,
        role: In([UserRole.ADMIN, UserRole.SUPERADMIN]),
      },
    });

    if (!admin) {
      throw new NotFoundException('Admin topilmadi');
    }

    // Superadminni yangilash cheklovi
    if (admin.role === UserRole.SUPERADMIN) {
      // Faqat ism/familiya/telefon yangilanishi mumkin, isActive EMAS
      if (dto.isActive !== undefined) {
        throw new ForbiddenException(
          'Superadmin faollik holatini o\'zgartirib bo\'lmaydi',
        );
      }
    }

    // Yangilash
    if (dto.firstName !== undefined) admin.firstName = dto.firstName;
    if (dto.lastName !== undefined) admin.lastName = dto.lastName;
    if (dto.phone !== undefined) admin.phone = dto.phone;
    if (dto.isActive !== undefined) admin.isActive = dto.isActive;

    const saved = await this.userRepository.save(admin);

    this.logger.log(`✏️ Admin yangilandi: ${saved.email} (ID: ${saved.id})`);

    return {
      message: 'Admin muvaffaqiyatli yangilandi',
      admin: {
        id: saved.id,
        firstName: saved.firstName,
        lastName: saved.lastName,
        email: saved.email,
        phone: saved.phone,
        role: saved.role,
        isActive: saved.isActive,
        updatedAt: saved.updatedAt,
      },
    };
  }

  // ================================================================
  // ADMIN FUNKSIYASINI YOQISH / O'CHIRISH
  // ================================================================

  /**
   * Admin huquqini yoqish yoki o'chirish.
   *
   * isAdminEnabled = true  → role='admin' (admin bo'ladi)
   * isAdminEnabled = false → role='user'  (oddiy foydalanuvchi bo'ladi)
   *
   * MUHIM: Foydalanuvchi HECH QACHON o'chirilMAYDI!
   * Faqat roli o'zgaradi.
   *
   * HIMOYA: Superadmin rolini o'zgartirib bo'LMAYDI.
   */
  async toggleAdminFeature(
    adminId: string,
    dto: ToggleAdminFeatureDto,
  ): Promise<any> {
    const user = await this.userRepository.findOne({
      where: { id: adminId },
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    // Superadminni o'zgartirib bo'lmaydi
    if (user.role === UserRole.SUPERADMIN) {
      throw new ForbiddenException(
        'Superadmin huquqini o\'zgartirib bo\'lmaydi. ' +
        'Superadmin faqat .env orqali boshqariladi.',
      );
    }

    const previousRole = user.role;

    if (dto.isAdminEnabled) {
      user.role = UserRole.ADMIN;
      user.isActive = true; // Admin yoqilganda faollashtirish
    } else {
      user.role = UserRole.USER;
      // isActive o'zgarmaydi — foydalanuvchi tizimda qoladi
    }

    await this.userRepository.save(user);

    this.logger.log(
      `🔄 Admin toggle: ${user.email} | ${previousRole} → ${user.role} ` +
      `(${dto.isAdminEnabled ? 'YOQILDI' : 'O\'CHIRILDI'})`,
    );

    return {
      message: dto.isAdminEnabled
        ? `${user.email} admin huquqi YOQILDI`
        : `${user.email} admin huquqi O'CHIRILDI (foydalanuvchi sifatida qoldi)`,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        isActive: user.isActive,
        previousRole,
      },
    };
  }

  // ================================================================
  // BITTA ADMIN MA'LUMOTLARI
  // ================================================================

  async getAdminById(adminId: string): Promise<any> {
    const admin = await this.userRepository.findOne({
      where: {
        id: adminId,
        role: In([UserRole.ADMIN, UserRole.SUPERADMIN]),
      },
      select: [
        'id', 'firstName', 'lastName', 'email', 'username',
        'phone', 'role', 'isActive', 'isEmailVerified',
        'createdAt', 'updatedAt',
      ],
    });

    if (!admin) {
      throw new NotFoundException('Admin topilmadi');
    }

    return {
      ...admin,
      isSuperadmin: admin.role === UserRole.SUPERADMIN,
      canBeModified: admin.role !== UserRole.SUPERADMIN,
    };
  }
}
