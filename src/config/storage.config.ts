import { registerAs } from '@nestjs/config';

/** Bunny.net Cloud Storage sozlamalari */
export default registerAs('storage', () => ({
  hostname: process.env.BUNNY_STORAGE_HOSTNAME || 'storage.bunnycdn.com',
  username: process.env.BUNNY_STORAGE_USERNAME || '',
  password: process.env.BUNNY_STORAGE_PASSWORD || '',
  storageZone: process.env.BUNNY_STORAGE_ZONE || '',
  cdnUrl: process.env.BUNNY_CDN_URL || '',
  maxFileSizeMb: parseInt(process.env.BUNNY_MAX_FILE_SIZE_MB || '5', 10),
}));
