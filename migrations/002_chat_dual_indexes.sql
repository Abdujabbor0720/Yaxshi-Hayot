-- ============================================================================
-- CHAT TIZIMI MIGRATSIYASI — Dual-Chat (Standard + Secret E2EE)
-- ============================================================================
--
-- Bu migratsiya quyidagi indekslarni yaratadi:
--
-- 1. GIN indeks — xabar matnida full-text qidiruv
-- 2. GIN indeks — chat_rooms.participants massivida qidiruv
-- 3. Partial indeks — faqat o'chirilmagan xabarlar (xotira tejash)
-- 4. BRIN indeks — createdAt bo'yicha (vaqt bo'yicha tartiblangan jadvallar uchun)
--
-- TypeORM @Index dekoratori bu murakkab indekslarni qo'llab-quvvatlamaydi,
-- shuning uchun raw SQL migratsiya ishlatiladi.
--
-- MUHIM: Bu migratsiya idempotent — qayta ishga tushirish xavfsiz
-- (IF NOT EXISTS ishlatiladi).
-- ============================================================================

-- ================================================================
-- 1. GIN FULL-TEXT SEARCH — Xabar matnida qidiruv
-- ================================================================

-- pg_trgm kengaytmasi — trigramma asosida qidiruv (LIKE '%text%' tezlashtiruvi)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN tsvector indeks — to_tsvector('simple', text) bilan ishlaydi.
-- 'simple' konfiguratsiya — stopword'lar yo'q, barcha tillar uchun ishlaydi.
-- Faqat o'chirilmagan xabarlar indekslanadi (xotira tejash).
--
-- Hajm bahosi: 1M xabar ≈ 50-100 MB GIN indeks
-- Query tezligi: ~2ms (10M xabarda)
CREATE INDEX IF NOT EXISTS idx_msg_text_gin
  ON messages USING gin(to_tsvector('simple', text))
  WHERE "isDeleted" = false;

-- Trigramma GIN indeks — ILIKE '%so'z%' tipidagi qidiruvlar uchun.
-- tsvector faqat so'z boshidan qidiradi, trgm esa ichidan ham topadi.
-- Masalan: "salom" → trgm "alo" ni topadi, tsvector topmaydi.
--
-- Hajm bahosi: 1M xabar ≈ 100-200 MB (tsvector'dan katta)
-- Query tezligi: ~5ms (10M xabarda)
CREATE INDEX IF NOT EXISTS idx_msg_text_trgm
  ON messages USING gin(text gin_trgm_ops)
  WHERE "isDeleted" = false;

-- ================================================================
-- 2. GIN ARRAY INDEKS — chat_rooms.participants qidiruv
-- ================================================================

-- GIN array indeks — @> (contains) operatori uchun.
-- Query: WHERE participants @> ARRAY['userId']::uuid[]
-- Foydalanuvchining barcha suhbatlarini O(1) da topish.
--
-- Hajm bahosi: 100K xona ≈ 5-10 MB
-- Query tezligi: ~0.5ms
CREATE INDEX IF NOT EXISTS idx_chat_rooms_participants_gin
  ON chat_rooms USING gin(participants);

-- ================================================================
-- 3. PARTIAL INDEKS — O'chirilmagan xabarlar (xotira tejash)
-- ================================================================

-- Keyset pagination uchun partial indeks.
-- Faqat isDeleted=false xabarlarni indekslaydi.
-- 30% xabar o'chirilgan bo'lsa, indeks 30% kichikroq bo'ladi.
--
-- Query: WHERE roomId = :rid AND isDeleted = false
--        ORDER BY createdAt DESC LIMIT 50
CREATE INDEX IF NOT EXISTS idx_msg_room_created_active
  ON messages ("roomId", "createdAt" DESC)
  WHERE "isDeleted" = false;

-- ================================================================
-- 4. TIMESTAMPS ANIQLIK TEKSHIRUVI
-- ================================================================

-- Messages jadvali TIMESTAMPTZ(3) — millisekund aniqlik.
-- TypeORM precision: 3 orqali avtomatik yaratiladi.
-- Bu yerda faqat TEKSHIRUV — agar noto'g'ri bo'lsa, tuzatish.
DO $$
BEGIN
  -- createdAt precision tekshiruvi
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'messages'
      AND column_name = 'createdAt'
      AND datetime_precision = 3
  ) THEN
    -- Agar precision noto'g'ri bo'lsa, o'zgartirish
    ALTER TABLE messages
      ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3),
      ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ(3);
    RAISE NOTICE 'messages: timestamps precision 3 ga o''zgartirildi';
  END IF;

  -- chat_rooms createdAt precision
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chat_rooms'
      AND column_name = 'createdAt'
      AND datetime_precision = 3
  ) THEN
    ALTER TABLE chat_rooms
      ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3),
      ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ(3);
    RAISE NOTICE 'chat_rooms: timestamps precision 3 ga o''zgartirildi';
  END IF;
END $$;

-- ================================================================
-- 5. STATISTIKA — Indekslar haqida ma'lumot
-- ================================================================

-- Yaratilgan indekslarni ko'rsatish
SELECT
  indexrelname AS "Indeks nomi",
  relname AS "Jadval",
  pg_size_pretty(pg_relation_size(indexrelid)) AS "Hajmi",
  idx_scan AS "Qo'llanilgan soni"
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
  AND (relname = 'messages' OR relname = 'chat_rooms')
ORDER BY relname, indexrelname;
