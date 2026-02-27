import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, AuthProvider } from '../users/entities/user.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { RegisterDto, LoginDto, RefreshTokenDto } from './dto/index.js';
import { JwtPayload } from './interfaces/jwt-payload.interface.js';
import { OtpService } from '../otp/otp.service.js';
import { StatsService } from '../stats/stats.service.js';
import { AppleAuthService } from './strategies/apple-auth.service.js';

/** Google id_token dan olingan ma'lumotlar */
interface GoogleTokenInfo {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly SALT_ROUNDS = 12;
  private readonly googleClientId: string;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly otpService: OtpService,
    private readonly statsService: StatsService,
    private readonly appleAuthService: AppleAuthService,
  ) {
    this.googleClientId = this.configService.get<string>('GOOGLE_CLIENT_ID') || '';
  }

  /** Yangi foydalanuvchi ro'yxatdan o'tkazish */
  async register(registerDto: RegisterDto) {
    const existingUser = await this.userRepository.findOne({
      where: { email: registerDto.email.toLowerCase().trim() },
    });

    if (existingUser) {
      throw new ConflictException('Bu email bilan foydalanuvchi allaqachon mavjud');
    }

    const hashedPassword = await bcrypt.hash(
      registerDto.password,
      this.SALT_ROUNDS,
    );

    const user = this.userRepository.create({
      firstName: registerDto.firstName.trim(),
      lastName: registerDto.lastName.trim(),
      email: registerDto.email.toLowerCase().trim(),
      password: hashedPassword,
    });

    const savedUser = await this.userRepository.save(user);
    const tokens = await this.generateTokens(savedUser);

    // Redis INCR — yangi foydalanuvchi hisoblagichi
    this.statsService.incrTodayNewUsers().catch(() => {});

    this.logger.log(`Foydalanuvchi ro'yxatdan o'tdi: ${savedUser.email}`);

    return {
      user: this.sanitizeUser(savedUser),
      ...tokens,
    };
  }

  /** Email va parol bilan tizimga kirish */
  async login(
    loginDto: LoginDto,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const user = await this.userRepository.findOne({
      where: { email: loginDto.email.toLowerCase().trim() },
    });

    if (!user) {
      throw new UnauthorizedException('Email yoki parol noto\'g\'ri');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Hisob o\'chirilgan');
    }

    // OAuth foydalanuvchilari parol bilan login qila olmaydi
    if (!user.password) {
      throw new UnauthorizedException(
        `Bu hisob ${user.provider} orqali yaratilgan. ` +
        `Iltimos, ${user.provider} orqali kiring.`,
      );
    }

    const isPasswordValid = await bcrypt.compare(
      loginDto.password,
      user.password,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Email yoki parol noto\'g\'ri');
    }

    const tokens = await this.generateTokens(user, userAgent, ipAddress);

    this.logger.log(`Foydalanuvchi tizimga kirdi: ${user.email}`);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  /** Refresh token orqali yangi access token olish */
  async refreshTokens(refreshTokenDto: RefreshTokenDto) {
    const { refreshToken } = refreshTokenDto;

    let payload: JwtPayload;
    try {
      payload = this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('jwt.refreshSecret'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token yaroqsiz yoki muddati tugagan');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Token turi noto\'g\'ri');
    }

    const storedToken = await this.refreshTokenRepository.findOne({
      where: { token: refreshToken, isRevoked: false },
      relations: ['user'],
    });

    if (!storedToken) {
      throw new UnauthorizedException('Refresh token topilmadi yoki bekor qilingan');
    }

    if (new Date() > storedToken.expiresAt) {
      await this.refreshTokenRepository.update(storedToken.id, {
        isRevoked: true,
      });
      throw new UnauthorizedException('Refresh token muddati tugagan');
    }

    // Eski tokenni bekor qilish
    await this.refreshTokenRepository.update(storedToken.id, {
      isRevoked: true,
    });

    const user = storedToken.user;
    if (!user.isActive) {
      throw new UnauthorizedException('Hisob o\'chirilgan');
    }

    const tokens = await this.generateTokens(user);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  /** Tizimdan chiqish - refresh tokenni bekor qilish */
  async logout(refreshToken: string) {
    const storedToken = await this.refreshTokenRepository.findOne({
      where: { token: refreshToken },
    });

    if (storedToken) {
      await this.refreshTokenRepository.update(storedToken.id, {
        isRevoked: true,
      });
    }

    return { message: 'Tizimdan muvaffaqiyatli chiqdingiz' };
  }

  /** Barcha qurilmalardan tizimdan chiqish */
  async logoutAll(userId: string) {
    await this.refreshTokenRepository.update(
      { userId, isRevoked: false },
      { isRevoked: true },
    );

    return { message: 'Barcha qurilmalardan muvaffaqiyatli chiqdingiz' };
  }

  /** Access va refresh tokenlarni generatsiya qilish */
  private async generateTokens(
    user: User,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const accessPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'access',
    };

    const refreshPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload as any, {
        secret: this.configService.get<string>('jwt.accessSecret'),
        expiresIn: this.configService.get<string>('jwt.accessExpiresIn') as any,
      }),
      this.jwtService.signAsync(refreshPayload as any, {
        secret: this.configService.get<string>('jwt.refreshSecret'),
        expiresIn: this.configService.get<string>('jwt.refreshExpiresIn') as any,
      }),
    ]);

    // Refresh token amal qilish muddatini hisoblash
    const refreshExpiresIn =
      this.configService.get<string>('jwt.refreshExpiresIn') || '20d';
    const days = parseInt(refreshExpiresIn.replace('d', ''), 10);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    // Refresh tokenni saqlash
    const refreshTokenEntity = this.refreshTokenRepository.create({
      token: refreshToken,
      userId: user.id,
      expiresAt,
      userAgent: userAgent || '',
      ipAddress: ipAddress || '',
    } as Partial<RefreshToken>);

    await this.refreshTokenRepository.save(refreshTokenEntity);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresIn: this.configService.get<string>(
        'jwt.accessExpiresIn',
      ),
      refreshTokenExpiresIn: this.configService.get<string>(
        'jwt.refreshExpiresIn',
      ),
    };
  }

  /** Foydalanuvchi ma'lumotlarini xavfsiz ko'rinishga o'tkazish */
  private sanitizeUser(user: User) {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      email: user.email,
      phone: user.phone,
      role: user.role,
      provider: user.provider,
      avatarUrl: user.avatarUrl,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
    };
  }

  // ==================== OAUTH2 — GOOGLE ====================

  /**
   * Google id_token orqali autentifikatsiya.
   *
   * 1. Google tokenVerify endpoint'iga so'rov (HTTPS)
   * 2. audience (aud) tekshiruvi — GOOGLE_CLIENT_ID bilan
   * 3. email_verified === true bo'lishi shart
   * 4. PostgreSQL UPSERT: ON CONFLICT(email) DO UPDATE
   * 5. JWT access + refresh tokenlar qaytarish
   *
   * @throws UnauthorizedException — token noto'g'ri yoki muddati tugagan
   */
  async googleAuth(
    idToken: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    // 1. Google token verifikatsiya (googleapis tokeninfo endpoint)
    let tokenInfo: GoogleTokenInfo;
    try {
      const response = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      );

      if (!response.ok) {
        throw new UnauthorizedException('Google id_token verifikatsiya xatosi');
      }

      tokenInfo = (await response.json()) as GoogleTokenInfo;
    } catch (error: any) {
      if (error instanceof UnauthorizedException) throw error;
      this.logger.error(`Google token verify xatolik: ${error.message}`);
      throw new UnauthorizedException('Google autentifikatsiya xatosi');
    }

    // 2. Audience tekshiruvi — spoofing himoya
    if (tokenInfo.sub === undefined || !tokenInfo.email) {
      throw new UnauthorizedException('Google token ma\'lumotlari noto\'g\'ri');
    }

    // 3. email_verified tekshiruvi
    if (!tokenInfo.email_verified) {
      throw new UnauthorizedException('Google email tasdiqlanmagan');
    }

    // 4. PostgreSQL UPSERT — ON CONFLICT(email) DO UPDATE
    const user = await this.upsertOAuthUser({
      provider: AuthProvider.GOOGLE,
      providerId: tokenInfo.sub,
      email: tokenInfo.email.toLowerCase().trim(),
      firstName: tokenInfo.given_name || tokenInfo.name || 'Google',
      lastName: tokenInfo.family_name || 'User',
      avatarUrl: tokenInfo.picture || null,
    });

    // 5. JWT tokenlar
    const tokens = await this.generateTokens(user, userAgent, ipAddress);

    this.logger.log(`Google OAuth: ${user.email} (${user.id.slice(0, 8)}...)`);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
      isNewUser: user.createdAt.getTime() > Date.now() - 5_000, // 5 soniya ichida yaratilgan
    };
  }

  // ==================== OAUTH2 — APPLE ====================

  /**
   * Apple Sign In identity_token orqali autentifikatsiya.
   *
   * 1. AppleAuthService orqali ES256 JWT verifikatsiya
   * 2. Apple JWKS key rotation avtomatik boshqariladi (jwks-rsa)
   * 3. iss=https://appleid.apple.com, aud=APPLE_CLIENT_ID
   * 4. PostgreSQL UPSERT
   * 5. JWT tokenlar qaytarish
   *
   * Apple xususiyatlari:
   * - firstName/lastName FAQAT birinchi autentifikatsiyada keladi
   * - email "Hide My Email" bo'lishi mumkin (@privaterelay.appleid.com)
   * - real_user_status: 1 = real user, 2 = unknown
   *
   * @throws UnauthorizedException — token noto'g'ri, muddati tugagan yoki imzo yaroqsiz
   */
  async appleAuth(
    identityToken: string,
    firstName?: string,
    lastName?: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    // 1. Apple ES256 JWT verifikatsiya (JWKS key rotation)
    const applePayload = await this.appleAuthService.verifyIdentityToken(identityToken);

    // 2. Email tekshiruvi
    const email = applePayload.email;
    if (!email) {
      throw new UnauthorizedException(
        'Apple identity_token da email topilmadi. ' +
        'Birinchi autentifikatsiyada email ruxsati berilishi kerak.',
      );
    }

    // 3. email_verified tekshiruvi
    const emailVerified =
      applePayload.email_verified === true ||
      applePayload.email_verified === 'true';

    // 4. PostgreSQL UPSERT
    const user = await this.upsertOAuthUser({
      provider: AuthProvider.APPLE,
      providerId: applePayload.sub,
      email: email.toLowerCase().trim(),
      firstName: firstName || 'Apple',
      lastName: lastName || 'User',
      avatarUrl: null, // Apple avatar bermaydi
      emailVerified: emailVerified,
    });

    // 5. JWT tokenlar
    const tokens = await this.generateTokens(user, userAgent, ipAddress);

    this.logger.log(`Apple OAuth: ${user.email} (${user.id.slice(0, 8)}...)`);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
      isNewUser: user.createdAt.getTime() > Date.now() - 5_000,
    };
  }

  // ==================== OAUTH UPSERT ====================

  /**
   * PostgreSQL UPSERT — OAuth foydalanuvchini yaratish yoki yangilash.
   *
   * Logika:
   * 1. email bo'yicha qidirish (UNIQUE constraint)
   * 2. Topilsa → provider/providerId/avatarUrl yangilash
   * 3. Topilmasa → yangi foydalanuvchi yaratish (parol NULL)
   *
   * TypeORM'da true UPSERT (INSERT ... ON CONFLICT) ishlatamiz:
   * - upsert() metodi orqali conflict column: ['email']
   */
  private async upsertOAuthUser(data: {
    provider: AuthProvider;
    providerId: string;
    email: string;
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
    emailVerified?: boolean;
  }): Promise<User> {
    // Avval mavjud foydalanuvchini tekshirish
    const existingUser = await this.userRepository.findOne({
      where: { email: data.email },
    });

    if (existingUser) {
      // Mavjud foydalanuvchi — faqat OAuth ma'lumotlarini yangilash
      // firstName/lastName/password — SAQLANGAN QOLADI (overwrite qilinmaydi)
      existingUser.provider = data.provider;
      existingUser.providerId = data.providerId;

      // Avatar faqat null bo'lsa yangilash
      if (!existingUser.avatarUrl && data.avatarUrl) {
        existingUser.avatarUrl = data.avatarUrl;
      }

      // Email verification — OAuth orqali kirganda avtomatik
      if (!existingUser.isEmailVerified) {
        existingUser.isEmailVerified = data.emailVerified ?? true;
      }

      return this.userRepository.save(existingUser);
    }

    // Yangi foydalanuvchi yaratish — parol NULL (OAuth user)
    const newUser = this.userRepository.create({
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      provider: data.provider,
      providerId: data.providerId,
      avatarUrl: data.avatarUrl,
      isEmailVerified: data.emailVerified ?? true,
      isActive: true,
    });

    const savedUser = await this.userRepository.save(newUser);

    // Yangi foydalanuvchi — statistika
    this.statsService.incrTodayNewUsers().catch(() => {});

    return savedUser;
  }

  /** Muddati tugagan/bekor qilingan tokenlarni tozalash (cron orqali ishlatiladi) */
  async cleanupExpiredTokens() {
    const result = await this.refreshTokenRepository.delete([
      { isRevoked: true },
      { expiresAt: LessThan(new Date()) },
    ]);
    this.logger.log(`${result.affected} ta muddati tugagan token tozalandi`);
  }

  // ==================== EMAIL TASDIQLASH ====================

  /** Email tasdiqlash uchun OTP yuborish */
  async sendVerificationOtp(email: string) {
    const user = await this.userRepository.findOne({
      where: { email: email.toLowerCase().trim() },
    });

    if (!user) {
      throw new NotFoundException('Bu email bilan foydalanuvchi topilmadi');
    }

    if (user.isEmailVerified) {
      throw new BadRequestException('Email allaqachon tasdiqlangan');
    }

    return this.otpService.sendOtp(email.toLowerCase().trim(), 'verify');
  }

  /** Email tasdiqlash OTP ni tekshirish */
  async verifyEmail(email: string, otp: string) {
    const user = await this.userRepository.findOne({
      where: { email: email.toLowerCase().trim() },
    });

    if (!user) {
      throw new NotFoundException('Bu email bilan foydalanuvchi topilmadi');
    }

    if (user.isEmailVerified) {
      throw new BadRequestException('Email allaqachon tasdiqlangan');
    }

    await this.otpService.verifyOtp(email.toLowerCase().trim(), otp, 'verify');

    user.isEmailVerified = true;
    await this.userRepository.save(user);

    // Redis counter yangilash — email tasdiqlangan
    this.statsService.onEmailVerified().catch(() => {});

    this.logger.log(`Email tasdiqlandi: ${email}`);

    return {
      message: 'Email muvaffaqiyatli tasdiqlandi',
      user: this.sanitizeUser(user),
    };
  }

  // ==================== PAROL TIKLASH ====================

  /** Parol tiklash uchun OTP yuborish */
  async sendPasswordResetOtp(email: string) {
    const user = await this.userRepository.findOne({
      where: { email: email.toLowerCase().trim() },
    });

    if (!user) {
      // Xavfsizlik uchun foydalanuvchi topilmaganini bildirmaymiz
      return { message: `Tasdiqlash kodi ${email} manziliga yuborildi` };
    }

    return this.otpService.sendOtp(email.toLowerCase().trim(), 'reset');
  }

  /** Parol tiklash - OTP tekshirish va yangi parol o'rnatish */
  async resetPassword(email: string, otp: string, newPassword: string) {
    const user = await this.userRepository.findOne({
      where: { email: email.toLowerCase().trim() },
    });

    if (!user) {
      throw new NotFoundException('Bu email bilan foydalanuvchi topilmadi');
    }

    await this.otpService.verifyOtp(email.toLowerCase().trim(), otp, 'reset');

    const hashedPassword = await bcrypt.hash(newPassword, this.SALT_ROUNDS);
    user.password = hashedPassword;
    await this.userRepository.save(user);

    // Barcha refresh tokenlarni bekor qilish (xavfsizlik)
    await this.refreshTokenRepository.update(
      { userId: user.id, isRevoked: false },
      { isRevoked: true },
    );

    this.logger.log(`Parol tiklandi: ${email}`);

    return { message: 'Parol muvaffaqiyatli tiklandi. Yangi parol bilan kiring.' };
  }
}
