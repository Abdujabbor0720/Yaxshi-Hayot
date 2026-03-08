/** JWT token ichidagi ma'lumotlar tuzilishi */
export interface JwtPayload {
  /** Foydalanuvchi UUID */
  sub: string;
  /** Telegram foydalanuvchi ID */
  telegramId: string;
  /** Foydalanuvchi roli */
  role: string;
  /** Token turi: access yoki refresh */
  type: 'access' | 'refresh';
}
