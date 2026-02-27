/**
 * ============================================================================
 * DATABASE MIGRATION — GIN Indexes for Production Performance
 * ============================================================================
 *
 * Bu migration qo'lda ishga tushirilishi kerak:
 *   psql -U postgres -d stadium_booking -f src/migrations/001-gin-indexes.sql
 *
 * Yoki TypeORM synchronize=true ishlatilsa, bu SQL entitydan keyin qo'lda ishlating.
 *
 * Indekslar:
 * 1. GIN Full-Text Search — messages.text uchun (search_messages event)
 * 2. GIN Array Index — chat_rooms.participants uchun (@> operator)
 */

-- ================================================================
-- 1. FULL-TEXT SEARCH INDEX — messages.text
-- ================================================================
-- chat.gateway.ts → handleSearchMessages:
--   WHERE to_tsvector('simple', msg.text) @@ plainto_tsquery('simple', :query)
--
-- Bu indekssiz: Sequential Scan (200K xabar = 500ms+)
-- GIN indeks bilan: Index Scan (200K xabar = <5ms)
-- ================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_msg_text_search
  ON messages
  USING gin(to_tsvector('simple', text));

-- ================================================================
-- 2. GIN ARRAY INDEX — chat_rooms.participants
-- ================================================================
-- chat.gateway.ts → handleGetRooms, handleCreateRoom:
--   WHERE participants @> ARRAY['userId']::uuid[]
--
-- Bu indekssiz: Sequential Scan (50K xona = 100ms+)
-- GIN indeks bilan: Index Scan (50K xona = <2ms)
-- ================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_chat_rooms_participants_gin
  ON chat_rooms
  USING gin(participants);

-- ================================================================
-- 3. PARTIAL INDEX — faqat o'chirilmagan xabarlar (xotira tejash)
-- ================================================================
-- Mavjud idx_msg_room_id_active indeks partial qilish:
-- Faqat isDeleted=false qatorlar indekslanadi.
-- ================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_msg_room_created_active
  ON messages (room_id, created_at DESC)
  WHERE is_deleted = false;

-- ================================================================
-- 4. MODERATION LOG INDEX — admin panel pagination
-- ================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_moderation_log_status_created
  ON moderation_logs (status, created_at DESC);
