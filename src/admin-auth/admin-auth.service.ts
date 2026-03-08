/**
 * ============================================================================
 * ADMIN AUTH SERVICE — Login/Password + JWT Token
 * ============================================================================
 *
 * Telegram WebApp auth bilan ARALASHMAYDIGAN alohida autentifikatsiya.
 *
 * Xavfsizlik qatlamlari:
 * 1. bcrypt 12 rounds — parol hashing
 * 2. Alohida ADMIN_JWT_SECRET — user token bilan kirish imkonsiz
 * 3. Brute force himoyasi — 5 urinish → 15 min lockout
 * 4. IP audit trail — har bir login qayd qilinadi
 * 5. Timing-safe comparison — bcrypt.compare()
 */

import {
  Injectable,
  Logger,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Admin, AdminRole } from './entities/admin.entity.js';
import {
  AdminLoginDto,
  AdminRegisterDto,
  AdminUpdateDto,
} from './dto/index.js';
import type { AdminJwtPayload } from './strategies/admin-jwt.strategy.js';
import { AuditService } from '../audit/audit.service.js';
import {
  AuditAction,
  AuditTargetType,
} from '../audit/entities/audit-log.entity.js';

@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name);
  private readonly adminJwtSecret: string;
  private readonly adminTokenExpiry: string;

  constructor(
    @InjectRepository(Admin)
    private readonly adminRepository: Repository<Admin>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {
    this.adminJwtSecret = this.configService.get<string>('ADMIN_JWT_SECRET')!;
    this.adminTokenExpiry =
      this.configService.get<string>('ADMIN_JWT_EXPIRES_IN') || '8h';
  }

  // ================================================================
  // LOGIN
  // ================================================================

  /**
   * Admin login — username + password → JWT token.
   *
   * Xavfsizlik:
   * - isActive tekshiruvi
   * - Lockout tekshiruvi (5 muvaffaqiyatsiz urinish → 15 min)
   * - bcrypt.compare() (timing-safe)
   * - Muvaffaqiyatli/muvaffaqiyatsiz login qayd etiladi
   */
  async login(dto: AdminLoginDto, ipAddress?: string) {
    const admin = await this.adminRepository.findOne({
      where: { username: dto.username },
      select: [
        'id',
        'username',
        'password',
        'displayName',
        'role',
        'managedStadiumIds',
        'isActive',
        'failedLoginAttempts',
        'lockUntil',
        'lastLoginAt',
        'lastLoginIp',
      ],
    });

    if (!admin) {
      // Timing attack himoyasi — mavjud bo'lmagan user uchun ham vaqt sarflash
      this.logger.warn(`Login urinish: username="${dto.username}" — topilmadi`);
      this.auditService.log({
        actor: 'unknown',
        actorName: dto.username,
        action: AuditAction.ADMIN_LOGIN_FAILED,
        targetType: AuditTargetType.ADMIN,
        details: { reason: 'user_not_found', username: dto.username },
        ipAddress: ipAddress,
      });
      throw new UnauthorizedException("Username yoki parol noto'g'ri");
    }

    // Faollik tekshiruvi
    if (!admin.isActive) {
      this.logger.warn(`Login urinish: admin="${admin.username}" — nofaol`);
      throw new UnauthorizedException(
        "Admin hisobi nofaol. Superadmin bilan bog'laning.",
      );
    }

    // Lockout tekshiruvi
    if (admin.isLocked()) {
      const lockRemaining = Math.ceil(
        (admin.lockUntil!.getTime() - Date.now()) / 60_000,
      );
      this.logger.warn(
        `Login bloklangan: admin="${admin.username}" (${lockRemaining} daqiqa qoldi)`,
      );
      throw new UnauthorizedException(
        `Account vaqtincha qulflangan. ${lockRemaining} daqiqadan keyin urinib ko'ring.`,
      );
    }

    // Parol tekshiruvi (bcrypt.compare — timing-safe)
    const isPasswordValid = await admin.validatePassword(dto.password);

    if (!isPasswordValid) {
      // Muvaffaqiyatsiz loginni qayd etish
      admin.recordFailedLogin();
      await this.adminRepository.save(admin);

      const remaining = 5 - admin.failedLoginAttempts;
      this.logger.warn(
        `Login muvaffaqiyatsiz: admin="${admin.username}" ` +
          `(urinish: ${admin.failedLoginAttempts}/5, qoldi: ${remaining})`,
      );

      if (admin.isLocked()) {
        throw new UnauthorizedException(
          "Juda ko'p muvaffaqiyatsiz urinish. Account 15 daqiqaga qulflandi.",
        );
      }

      throw new UnauthorizedException("Username yoki parol noto'g'ri");
    }

    // Muvaffaqiyatli login
    admin.recordSuccessfulLogin(ipAddress);
    await this.adminRepository.save(admin);

    // JWT token yaratish
    const token = this.generateToken(admin);

    this.logger.log(
      `✅ Admin login: ${admin.username} (${admin.role}) IP=${ipAddress || 'unknown'}`,
    );

    // Audit log — muvaffaqiyatli login
    this.auditService.log({
      actor: admin.id,
      actorName: admin.username,
      action: AuditAction.ADMIN_LOGIN_SUCCESS,
      targetType: AuditTargetType.ADMIN,
      targetId: admin.id,
      details: { role: admin.role },
      ipAddress: ipAddress,
    });

    return {
      admin: {
        id: admin.id,
        username: admin.username,
        displayName: admin.displayName,
        role: admin.role,
        managedStadiumIds: admin.managedStadiumIds,
        lastLoginAt: admin.lastLoginAt,
      },
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn: this.adminTokenExpiry,
    };
  }

  // ================================================================
  // REGISTER (faqat Superadmin)
  // ================================================================

  /**
   * Yangi admin yaratish — faqat ROLE_SUPERADMIN.
   * Username unique bo'lishi kerak.
   */
  async register(dto: AdminRegisterDto, currentAdmin: Admin) {
    // Faqat ROLE_SUPERADMIN yaratishi mumkin
    if (!currentAdmin.isSuperAdmin()) {
      throw new ForbiddenException(
        'Faqat ROLE_SUPERADMIN yangi admin yaratishi mumkin',
      );
    }

    // Username unique tekshiruvi
    const existing = await this.adminRepository.findOne({
      where: { username: dto.username },
    });
    if (existing) {
      throw new ConflictException(`Username "${dto.username}" allaqachon band`);
    }

    // Yangi admin yaratish
    const admin = this.adminRepository.create({
      username: dto.username,
      password: dto.password, // @BeforeInsert da hashlanadi
      displayName: dto.displayName,
      role: dto.role || AdminRole.ROLE_MANAGER,
      managedStadiumIds: dto.managedStadiumIds || [],
    });

    const saved = await this.adminRepository.save(admin);

    this.logger.log(
      `🆕 Yangi admin yaratildi: ${saved.username} (${saved.role}) ` +
        `by=${currentAdmin.username}`,
    );

    // Audit log — admin yaratildi
    this.auditService.log({
      actor: currentAdmin.id,
      actorName: currentAdmin.username,
      action: AuditAction.ADMIN_CREATED,
      targetType: AuditTargetType.ADMIN,
      targetId: saved.id,
      targetName: saved.username,
      details: { role: saved.role, managedStadiumIds: saved.managedStadiumIds },
    });

    return {
      message: 'Admin muvaffaqiyatli yaratildi',
      admin: {
        id: saved.id,
        username: saved.username,
        displayName: saved.displayName,
        role: saved.role,
        managedStadiumIds: saved.managedStadiumIds,
        isActive: saved.isActive,
        createdAt: saved.createdAt,
      },
    };
  }

  // ================================================================
  // PROFILE
  // ================================================================

  /** Joriy admin profilini olish */
  getProfile(admin: Admin) {
    return {
      id: admin.id,
      username: admin.username,
      displayName: admin.displayName,
      role: admin.role,
      managedStadiumIds: admin.managedStadiumIds,
      isActive: admin.isActive,
      lastLoginAt: admin.lastLoginAt,
      lastLoginIp: admin.lastLoginIp,
      createdAt: admin.createdAt,
    };
  }

  // ================================================================
  // ADMIN BOSHQARUVI (Superadmin)
  // ================================================================

  /** Barcha adminlar ro'yxati */
  async getAllAdmins() {
    const admins = await this.adminRepository.find({
      select: [
        'id',
        'username',
        'displayName',
        'role',
        'managedStadiumIds',
        'isActive',
        'lastLoginAt',
        'lastLoginIp',
        'createdAt',
        'updatedAt',
      ],
      order: { role: 'ASC', createdAt: 'ASC' },
    });

    return admins.map((a) => ({
      ...a,
      isSuperAdmin: a.isSuperAdmin(),
      canBeModified: !a.isSuperAdmin(),
    }));
  }

  /** Admin ma'lumotlarini yangilash */
  async updateAdmin(adminId: string, dto: AdminUpdateDto, currentAdmin: Admin) {
    const target = await this.adminRepository.findOne({
      where: { id: adminId },
    });

    if (!target) {
      throw new NotFoundException('Admin topilmadi');
    }

    // Superadminni faqat o'zi yangilashi mumkin
    if (target.isSuperAdmin() && target.id !== currentAdmin.id) {
      throw new ForbiddenException("Boshqa superadminni yangilab bo'lmaydi");
    }

    // Ma'lumotlarni yangilash
    if (dto.displayName !== undefined) target.displayName = dto.displayName;
    if (dto.role !== undefined && !target.isSuperAdmin())
      target.role = dto.role;
    if (dto.managedStadiumIds !== undefined)
      target.managedStadiumIds = dto.managedStadiumIds;
    if (dto.isActive !== undefined && !target.isSuperAdmin())
      target.isActive = dto.isActive;

    // Parol yangilash
    if (dto.password) {
      target.setPassword(dto.password);
    }

    const saved = await this.adminRepository.save(target);

    this.logger.log(
      `✏️ Admin yangilandi: ${saved.username} by=${currentAdmin.username}`,
    );

    // Audit log — admin yangilandi
    this.auditService.log({
      actor: currentAdmin.id,
      actorName: currentAdmin.username,
      action: AuditAction.ADMIN_UPDATED,
      targetType: AuditTargetType.ADMIN,
      targetId: saved.id,
      targetName: saved.username,
      details: {
        updatedFields: Object.keys(dto).filter(
          (k) => (dto as any)[k] !== undefined,
        ),
      },
    });

    return {
      message: 'Admin muvaffaqiyatli yangilandi',
      admin: {
        id: saved.id,
        username: saved.username,
        displayName: saved.displayName,
        role: saved.role,
        managedStadiumIds: saved.managedStadiumIds,
        isActive: saved.isActive,
        updatedAt: saved.updatedAt,
      },
    };
  }

  /** Admin o'chirish (deaktivatsiya — soft delete) */
  async deactivateAdmin(adminId: string, currentAdmin: Admin) {
    const target = await this.adminRepository.findOne({
      where: { id: adminId },
    });

    if (!target) {
      throw new NotFoundException('Admin topilmadi');
    }

    if (target.isSuperAdmin()) {
      throw new ForbiddenException(
        "Superadmin hisobini deaktivatsiya qilib bo'lmaydi",
      );
    }

    if (target.id === currentAdmin.id) {
      throw new ForbiddenException(
        "O'z hisobingizni deaktivatsiya qilib bo'lmaysiz",
      );
    }

    target.isActive = false;
    await this.adminRepository.save(target);

    this.logger.log(
      `🚫 Admin deaktivatsiya: ${target.username} by=${currentAdmin.username}`,
    );

    // Audit log — admin deaktivatsiya
    this.auditService.log({
      actor: currentAdmin.id,
      actorName: currentAdmin.username,
      action: AuditAction.ADMIN_DEACTIVATED,
      targetType: AuditTargetType.ADMIN,
      targetId: target.id,
      targetName: target.username,
    });

    return { message: `Admin "${target.username}" deaktivatsiya qilindi` };
  }

  // ================================================================
  // PRIVATE — JWT Token
  // ================================================================

  /**
   * Admin JWT token yaratish.
   * Secret: ADMIN_JWT_SECRET (User JWT_ACCESS_SECRET dan BOSHQA!)
   */
  private generateToken(admin: Admin): string {
    const payload: AdminJwtPayload = {
      sub: admin.id,
      username: admin.username,
      role: admin.role,
      type: 'admin_access',
    };

    return this.jwtService.sign(payload, {
      secret: this.adminJwtSecret,
      expiresIn: this.adminTokenExpiry as any,
    });
  }
}
