import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

/**
 * Telegram WebApp initData DTO.
 *
 * Frontend window.Telegram.WebApp.initData string ni yuboradi.
 * Backend HMAC-SHA256 bilan validatsiya qiladi.
 *
 * @example
 * {
 *   "initData": "query_id=AAH...&user=%7B%22id%22%3A123...&auth_date=1709548800&hash=abc123..."
 * }
 */
export class TelegramInitDataDto {
  @ApiProperty({
    description:
      'Telegram WebApp.initData string — ' +
      'window.Telegram.WebApp.initData dan olinadi. ' +
      'URL-encoded format (query string).',
    example:
      'query_id=AAH1234&user=%7B%22id%22%3A123456789%2C%22first_name%22%3A%22Ali%22%7D&auth_date=1709548800&hash=abc123def456',
  })
  @IsString({ message: "initData string bo'lishi kerak" })
  @IsNotEmpty({ message: "initData bo'sh bo'lmasligi kerak" })
  initData: string;
}
