import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ============================================================================
 * DROP UNUSED TABLES — Chat, Messages, Analysis olib tashlash
 * ============================================================================
 *
 * ChatModule, MessagesModule, AnalysisModule olib tashlangandan keyin
 * PostgreSQL'dan foydalanilmayotgan jadvallarni DROP qilish.
 *
 * IOPS tejash: Bu jadvallar autovacuum va WAL yozishni to'xtatadi.
 *
 * O'chirilayotgan jadvallar:
 * - chat_rooms — chat xonalari
 * - messages — standart xabarlar
 * - encrypted_messages — secret chat xabarlari
 * - analysis_sessions — AI tahlil sessiyalari
 * - analysis_assignments — AI tahlil topshiriqlari
 */
export class DropUnusedChatAnalysisTables1749843600000 implements MigrationInterface {
  name = 'DropUnusedChatAnalysisTables1749843600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Avval FK constraintlari bor jadvallarni tushirish
    // CASCADE bilan — bog'liq FK constraint'lar ham olib tashlanadi
    await queryRunner.query(
      `DROP TABLE IF EXISTS "encrypted_messages" CASCADE`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "messages" CASCADE`);
    await queryRunner.query(`DROP TABLE IF EXISTS "chat_rooms" CASCADE`);
    await queryRunner.query(
      `DROP TABLE IF EXISTS "analysis_assignments" CASCADE`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "analysis_sessions" CASCADE`);

    // Moderation log'dagi message FK constraint'ni olib tashlash (agar mavjud bo'lsa)
    await queryRunner.query(`
      ALTER TABLE "moderation_logs"
      DROP CONSTRAINT IF EXISTS "FK_moderation_logs_messageId"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Rollback — jadvallarni qayta yaratish (minimal schema)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "chat_rooms" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" varchar NOT NULL DEFAULT 'direct',
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_chat_rooms" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "roomId" uuid,
        "senderId" uuid,
        "text" text,
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_messages" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "encrypted_messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "roomId" uuid,
        "senderId" uuid,
        "ciphertext" text,
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_encrypted_messages" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "analysis_sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "status" varchar NOT NULL DEFAULT 'pending',
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_analysis_sessions" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "analysis_assignments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sessionId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_analysis_assignments" PRIMARY KEY ("id")
      )
    `);
  }
}
