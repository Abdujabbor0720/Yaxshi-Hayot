import { registerAs } from '@nestjs/config';

/** Email (SMTP) sozlamalari */
export default registerAs('smtp', () => ({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  user: process.env.SMTP_USER || '',
  password: process.env.SMTP_PASSWORD || '',
  from: process.env.SMTP_FROM || 'Yaxshi Hayot <noreply@yaxshihayot.uz>',
}));
