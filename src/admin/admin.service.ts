import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { Comment } from '../comments/entities/comment.entity.js';
import { AdminUserQueryDto, ChangeRoleDto } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';
import { StatsService } from '../stats/stats.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  AuditAction,
  AuditTargetType,
} from '../audit/entities/audit-log.entity.js';

/**
 * Admin xizmati.
 * Superadminlar adminlarni boshqaradi.
 * Adminlar oddiy foydalanuvchilarni boshqaradi.
 *
 * STATISTIKA: getStatistics() endi Redis'dan oladi (0 ta DB query).
 * Barcha CRUD operatsiyalarda StatsService INCR hooks chaqiriladi.
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    private readonly statsService: StatsService,
    private readonly auditService: AuditService,
  ) {}

  // ==================== FOYDALANUVCHILAR BOSHQARUVI ====================

  /** Barcha foydalanuvchilar ro'yxatini olish (filter bilan) */
  async getUsers(query: AdminUserQueryDto): Promise<PaginatedResult<User>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.userRepository
      .createQueryBuilder('user')
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.username',
        'user.email',
        'user.phone',
        'user.role',
        'user.isActive',
        'user.createdAt',
        'user.updatedAt',
      ]);

    // Rolga qarab filter
    if (query.role) {
      qb.andWhere('user.role = :role', { role: query.role });
    }

    // Faollik holatiga qarab filter
    if (query.isActive !== undefined) {
      const isActive = query.isActive === 'true';
      qb.andWhere('user.isActive = :isActive', { isActive });
    }

    // Qidiruv
    if (query.search) {
      const search = `%${query.search.toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(user.firstName) LIKE :search OR LOWER(user.lastName) LIKE :search OR LOWER(user.email) LIKE :search OR LOWER(user.username) LIKE :search)',
        { search },
      );
    }

    qb.orderBy('user.createdAt', 'DESC');

    const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

    return new PaginatedResult(data, total, page, limit);
  }

  /** Bitta foydalanuvchi ma'lumotlarini olish */
  async getUserById(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: [
        'id',
        'firstName',
        'lastName',
        'username',
        'email',
        'phone',
        'role',
        'isActive',
        'createdAt',
        'updatedAt',
      ],
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    // Qo'shimcha statistika
    const stadiumCount = await this.stadiumRepository.count({
      where: { ownerId: userId },
    });
    const bookingCount = await this.bookingRepository.count({
      where: { userId },
    });

    return { user, stats: { stadiumCount, bookingCount } };
  }

  /** Foydalanuvchi rolini o'zgartirish (faqat superadmin) */
  async changeUserRole(
    targetUserId: string,
    changeRoleDto: ChangeRoleDto,
    currentUser: User,
  ) {
    // Faqat superadmin rol o'zgartira oladi
    if (currentUser.role !== UserRole.SUPERADMIN) {
      throw new ForbiddenException("Faqat superadmin rol o'zgartira oladi");
    }

    const targetUser = await this.userRepository.findOne({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    // Superadmin boshqa superadminning rolini o'zgartira olmaydi
    if (targetUser.role === UserRole.SUPERADMIN) {
      throw new ForbiddenException(
        "Superadmin boshqa superadminning rolini o'zgartira olmaydi",
      );
    }

    // Superadmin rolini berish man etiladi (faqat seed orqali)
    if (changeRoleDto.role === UserRole.SUPERADMIN) {
      throw new BadRequestException(
        'Superadmin rolini faqat tizim administratori belgilashi mumkin',
      );
    }

    const oldRole = targetUser.role;
    targetUser.role = changeRoleDto.role;
    await this.userRepository.save(targetUser);

    // Redis counter yangilash — rol o'zgarishi
    this.statsService
      .onUserRoleChanged(oldRole, changeRoleDto.role)
      .catch(() => {});

    // Agar admin qilinsa — Telegram bot orqali xabardor qilinadi (kelajakda)
    if (changeRoleDto.role === UserRole.ADMIN && oldRole !== UserRole.ADMIN) {
      this.logger.log(
        `🛡️ Admin tayinlandi: ${targetUser.firstName} (tgId=${targetUser.telegramId})`,
      );
    }

    // Audit log — rol o'zgarishi
    this.auditService.log({
      actor: currentUser.id,
      actorName: currentUser.firstName,
      action: AuditAction.USER_ROLE_CHANGED,
      targetType: AuditTargetType.USER,
      targetId: targetUser.id,
      targetName: targetUser.firstName,
      details: { oldRole, newRole: changeRoleDto.role },
    });

    this.logger.log(
      `Rol o'zgartirildi: ${targetUser.email || targetUser.telegramId} | ${oldRole} → ${changeRoleDto.role} | Bajaruvchi: ${currentUser.email || currentUser.telegramId}`,
    );

    return {
      message: `Foydalanuvchi roli muvaffaqiyatli o'zgartirildi: ${changeRoleDto.role}`,
      user: {
        id: targetUser.id,
        email: targetUser.email,
        firstName: targetUser.firstName,
        lastName: targetUser.lastName,
        role: targetUser.role,
      },
    };
  }

  /** Foydalanuvchini bloklash/faollashtirish */
  async toggleUserStatus(targetUserId: string, currentUser: User) {
    const targetUser = await this.userRepository.findOne({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    // O'zini bloklay olmaydi
    if (targetUser.id === currentUser.id) {
      throw new BadRequestException("O'zingizni bloklay olmaysiz");
    }

    // Superadminni bloklab bo'lmaydi
    if (targetUser.role === UserRole.SUPERADMIN) {
      throw new ForbiddenException("Superadminni bloklab bo'lmaydi");
    }

    // Admin faqat oddiy foydalanuvchini bloklashi mumkin
    if (
      currentUser.role === UserRole.ADMIN &&
      targetUser.role !== UserRole.USER
    ) {
      throw new ForbiddenException(
        'Admin faqat oddiy foydalanuvchini bloklashi mumkin',
      );
    }

    targetUser.isActive = !targetUser.isActive;
    await this.userRepository.save(targetUser);

    // Redis counter yangilash — faollik holati o'zgarishi
    if (targetUser.isActive) {
      this.statsService.onUserActivated().catch(() => {});
    } else {
      this.statsService.onUserDeactivated().catch(() => {});
    }

    const statusText = targetUser.isActive ? 'faollashtirildi' : 'bloklandi';
    this.logger.log(
      `Foydalanuvchi ${statusText}: ${targetUser.email} | Bajaruvchi: ${currentUser.email}`,
    );

    return {
      message: `Foydalanuvchi ${statusText}`,
      isActive: targetUser.isActive,
    };
  }

  /** Foydalanuvchini o'chirish (faqat superadmin) */
  async deleteUser(targetUserId: string, currentUser: User) {
    if (currentUser.role !== UserRole.SUPERADMIN) {
      throw new ForbiddenException(
        "Faqat superadmin foydalanuvchini o'chira oladi",
      );
    }

    const targetUser = await this.userRepository.findOne({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    // Superadminni o'chirib bo'lmaydi
    if (targetUser.role === UserRole.SUPERADMIN) {
      throw new ForbiddenException("Superadmin hisobini o'chirib bo'lmaydi");
    }

    // Redis counter yangilash — o'chirishdan oldin ma'lumotlarni olish
    const wasActive = targetUser.isActive;
    const role = targetUser.role;

    await this.userRepository.remove(targetUser);

    // Redis DECR hooks
    this.statsService.onUserDeleted(wasActive, role).catch(() => {});

    this.logger.log(
      `Foydalanuvchi o'chirildi: ${targetUser.email} | Bajaruvchi: ${currentUser.email}`,
    );

    return { message: "Foydalanuvchi muvaffaqiyatli o'chirildi" };
  }

  // ==================== STADIONLAR BOSHQARUVI ====================

  /** Barcha stadionlar ro'yxati (admin uchun) */
  async getAllStadiums(page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [data, total] = await this.stadiumRepository.findAndCount({
      relations: ['owner'],
      select: {
        owner: { id: true, firstName: true, lastName: true, email: true },
      },
      order: { createdAt: 'DESC' },
      take: limit,
      skip,
    });

    return new PaginatedResult(data, total, page, limit);
  }

  /** Stadionni o'chirish (admin) */
  async deleteStadium(stadiumId: string, currentUser: User) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    stadium.isActive = false;
    await this.stadiumRepository.save(stadium);

    // Redis counter yangilash — stadion deaktivatsiya
    this.statsService.onStadiumDeactivated().catch(() => {});

    this.logger.log(
      `Stadion o'chirildi: ${stadium.name} | Bajaruvchi: ${currentUser.email}`,
    );

    return { message: "Stadion muvaffaqiyatli o'chirildi" };
  }

  // ==================== IZOHLAR BOSHQARUVI ====================

  /** Izohni o'chirish (admin) */
  async deleteComment(commentId: string, currentUser: User) {
    const comment = await this.commentRepository.findOne({
      where: { id: commentId },
    });

    if (!comment) {
      throw new NotFoundException('Izoh topilmadi');
    }

    await this.commentRepository.remove(comment);

    // Redis counter yangilash — izoh o'chirildi
    this.statsService.decrCommentsTotal().catch(() => {});

    this.logger.log(
      `Izoh o'chirildi: ${commentId} | Bajaruvchi: ${currentUser.email}`,
    );

    return { message: "Izoh muvaffaqiyatli o'chirildi" };
  }

  // ==================== STATISTIKA ====================

  /**
   * Umumiy statistikani olish (superadmin dashboard).
   *
   * YANGI: Barcha ma'lumotlar Redis Hash'dan olinadi — 0 ta DB query.
   * StatsService.getAdminDashboard() orqali HGETALL 1 round-trip (~0.3ms).
   *
   * ESKI (o'chirildi): 14 ta SELECT COUNT(*) query — ~3-5 soniya.
   */
  async getStatistics() {
    return this.statsService.getAdminDashboard();
  }
}
