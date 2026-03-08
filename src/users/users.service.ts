import {
  Injectable,
  Inject,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { User } from './entities/user.entity.js';
import { UpdateProfileDto, UpdateUsernameDto } from './dto/index.js';

// Foydalanuvchi olib bo'lmaydigan band username'lar
const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'support',
  'help',
  'system',
  'moderator',
  'stadion',
  'stadium',
  'booking',
  'login',
  'register',
  'settings',
  'profile',
  'api',
  'root',
  'null',
  'undefined',
  'search',
  'explore',
]);

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  async findById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id, isActive: true },
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    return user;
  }

  async findByUsername(username: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { username: username.toLowerCase(), isActive: true },
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    return user;
  }

  async getProfile(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId, isActive: true },
      relations: ['stadiums'],
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    return this.sanitizeUser(user);
  }

  async getPublicProfile(username: string) {
    // Ommaviy profilni 120 soniyaga keshlash
    const cacheKey = `user:profile:${username.toLowerCase()}`;
    try {
      const cached = await this.cacheManager.get(cacheKey);
      if (cached) return cached;
    } catch {}

    const user = await this.userRepository.findOne({
      where: { username: username.toLowerCase(), isActive: true },
      relations: ['stadiums'],
    });

    if (!user) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    const publicProfile = {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      createdAt: user.createdAt,
      stadiums: user.stadiums
        ?.filter((s) => s.isActive)
        .map((s) => ({
          id: s.id,
          name: s.name,
          address: s.address,
          city: s.city,
          pricePerHour: s.pricePerHour,
          averageRating: s.averageRating,
          totalRatings: s.totalRatings,
          createdAt: s.createdAt,
        })),
    };

    // Natijani keshlash
    try {
      await this.cacheManager.set(cacheKey, publicProfile, 120000);
    } catch {}
    return publicProfile;
  }

  async updateProfile(userId: string, updateProfileDto: UpdateProfileDto) {
    const user = await this.findById(userId);

    if (updateProfileDto.firstName) {
      user.firstName = updateProfileDto.firstName.trim();
    }
    if (updateProfileDto.lastName) {
      user.lastName = updateProfileDto.lastName.trim();
    }
    if (updateProfileDto.phone !== undefined) {
      user.phone = updateProfileDto.phone;
    }

    const saved = await this.userRepository.save(user);
    return this.sanitizeUser(saved);
  }

  async updateUsername(userId: string, updateUsernameDto: UpdateUsernameDto) {
    const normalizedUsername = updateUsernameDto.username.toLowerCase().trim();

    // Band username'larni tekshirish
    if (RESERVED_USERNAMES.has(normalizedUsername)) {
      throw new BadRequestException('Bu username mavjud emas');
    }

    // Username allaqachon bandligini tekshirish
    const existingUser = await this.userRepository.findOne({
      where: { username: normalizedUsername },
    });

    if (existingUser && existingUser.id !== userId) {
      throw new ConflictException('Username allaqachon band');
    }

    await this.userRepository.update(userId, {
      username: normalizedUsername,
    });

    return {
      username: normalizedUsername,
      message: 'Username muvaffaqiyatli yangilandi',
    };
  }

  async checkUsernameAvailability(username: string) {
    const normalized = username.toLowerCase().trim();

    if (RESERVED_USERNAMES.has(normalized)) {
      return { available: false, message: 'Bu username tizim tomonidan band' };
    }

    // Formatni tekshirish
    const usernameRegex = /^[a-z][a-z0-9_]*[a-z0-9]$/;
    if (
      !usernameRegex.test(normalized) ||
      normalized.length < 5 ||
      normalized.length > 32
    ) {
      return { available: false, message: "Username formati noto'g'ri" };
    }

    if (normalized.includes('__')) {
      return {
        available: false,
        message: "Username ketma-ket pastki chiziq bo'lishi mumkin emas",
      };
    }

    const existing = await this.userRepository.findOne({
      where: { username: normalized },
    });

    return {
      available: !existing,
      message: existing
        ? 'Username allaqachon band'
        : "Username mavjud (bo'sh)",
    };
  }

  async searchByUsername(query: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [users, total] = await this.userRepository.findAndCount({
      where: {
        username: ILike(`%${query.toLowerCase()}%`),
        isActive: true,
      },
      select: ['id', 'firstName', 'lastName', 'username', 'createdAt'],
      take: limit,
      skip,
      order: {
        username: 'ASC',
      },
    });

    return {
      data: users,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page < Math.ceil(total / limit),
        hasPreviousPage: page > 1,
      },
    };
  }

  private sanitizeUser(user: User) {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      email: user.email,
      phone: user.phone,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      stadiums: user.stadiums?.filter((s) => s.isActive),
    };
  }
}
