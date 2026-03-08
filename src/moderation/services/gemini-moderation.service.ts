/**
 * ============================================================================
 * GEMINI MODERATION SERVICE — Batch-Optimized AI Moderatsiya
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │        BATCH-OPTIMIZED GEMINI MODERATION PIPELINE              │
 * │                                                                │
 * │  TIER 1: gemini-2.0-flash + BatchAccumulator                  │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  ✦ BatchAccumulator: 10 xabar = 1 API so'rov             │ │
 * │  │  ✦ Auto-flush: 3s timeout yoki 10 xabar to'lganda        │ │
 * │  │  ✦ Natija: API chaqiruvlari 10x KAMAYADI                 │ │
 * │  │  ✦ Tez (100-200ms per batch)                              │ │
 * │  │  ✦ Arzon (10 xabar narxi ≈ 1 xabar narxi)               │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  TIER 2: gemini-1.5-pro (Admin Deep Audit)                    │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  ✦ BullMQ deep-audit queue orqali (non-blocking)          │ │
 * │  │  ✦ Chuqur tahlil (kontekst, niyat, sub-text)            │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Circuit Breaker: Multi-Stage (5 holat)                       │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  CLOSED → LOCAL_ONLY (latency>500ms, 30s)                 │ │
 * │  │  CLOSED → OPEN (5 failures) → HALF_OPEN → DEGRADED       │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Throttling: Token Bucket RPM=15, retry 3x                    │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import type { GenerativeModel } from '@google/generative-ai';
import { CircuitBreakerService } from './circuit-breaker.service.js';
import { MetricsService } from '../../common/metrics/metrics.service.js';

// ================================================================
// INTERFACES
// ================================================================

/** Bitta xabar uchun AI moderatsiya natijasi */
export interface ModerationResult {
  flagged: boolean;
  category:
    | 'insult'
    | 'profanity'
    | 'threat'
    | 'hate_speech'
    | 'spam'
    | 'security'
    | 'other'
    | 'clean';
  confidence: number;
  reason: string;
  suggestedWarning: string;
}

/** Batch tahlil uchun xabar kiritma */
export interface ModerationInput {
  messageId: string;
  text: string;
}

/** Batch natijasi */
export interface BatchModerationResult extends ModerationResult {
  messageId: string;
}

/** TIER 2: Admin Deep Audit natijasi */
export interface DeepAuditResult {
  flagged: boolean;
  category: string;
  confidence: number;
  detailedAnalysis: string;
  severityLevel: 'low' | 'medium' | 'high' | 'critical';
  recommendations: string[];
  contextAnalysis: string;
  suggestedWarning: string;
  modelUsed: string;
}

// ================================================================
// BATCH ACCUMULATOR — 10 xabar birga
// ================================================================

interface PendingMessage {
  text: string;
  resolve: (result: ModerationResult) => void;
  addedAt: number;
}

@Injectable()
export class GeminiModerationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GeminiModerationService.name);

  // ================================================================
  // DUAL MODEL
  // ================================================================
  private flashModel: GenerativeModel | null = null;
  private proModel: GenerativeModel | null = null;
  private isConfigured = false;

  // ================================================================
  // BATCH ACCUMULATOR — 10 messages per API call
  // ================================================================

  /** Batch hajmi — 1 API so'rovda nechta xabar */
  private readonly BATCH_SIZE = 10;

  /** Auto-flush timeout (ms) — batch to'lmasa ham yuboriladi */
  private readonly BATCH_FLUSH_TIMEOUT_MS = 3_000;

  /** Pending messages — batch to'lguncha kutish */
  private pendingMessages: PendingMessage[] = [];

  /** Flush timer */
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  /** Flush lock — bir vaqtda faqat bitta flush */
  private flushing = false;

  // ================================================================
  // THROTTLING
  // ================================================================
  private readonly MAX_RPM = 15;
  private readonly MIN_INTERVAL_MS = 4_000;
  private lastRequestTime = 0;
  private currentMinuteRequests = 0;
  private minuteStartTime = 0;

  private readonly MAX_RETRIES = 3;
  private readonly RETRY_BASE_DELAY_MS = 2_000;
  private readonly RATE_LIMIT_WAIT_MS = 60_000;

  constructor(
    private readonly configService: ConfigService,
    private readonly circuitBreaker: CircuitBreakerService,
    private readonly metrics: MetricsService,
  ) {}

  onModuleInit(): void {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');

    if (!apiKey) {
      this.logger.warn(
        '⚠️ GEMINI_API_KEY .env da topilmadi. ' + "AI moderatsiya O'CHIRILGAN.",
      );
      this.isConfigured = false;
      return;
    }

    try {
      const genAI = new GoogleGenerativeAI(apiKey);

      // ============================================================
      // TIER 1: Flash model — tez chat skanerlash
      // ============================================================
      const flashModelName =
        this.configService.get<string>('GEMINI_MODEL_FLASH') ||
        'gemini-2.0-flash';
      this.flashModel = genAI.getGenerativeModel({
        model: flashModelName,
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 2048, // Batch uchun ko'proq token
          responseMimeType: 'application/json',
        },
      });

      // ============================================================
      // TIER 2: Pro model — admin chuqur tahlil
      // Fallback: GEMINI_MODEL_PRO bo'sh bo'lsa → Flash model ishlatiladi
      // ============================================================
      const proModelName = this.configService.get<string>('GEMINI_MODEL_PRO');

      if (proModelName) {
        this.proModel = genAI.getGenerativeModel({
          model: proModelName,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048,
            responseMimeType: 'application/json',
          },
        });
      } else {
        // Fallback — Pro model mavjud emas, Flash model ishlatiladi
        this.proModel = genAI.getGenerativeModel({
          model: flashModelName,
          generationConfig: {
            temperature: 0.2, // Biroz yuqori — batafsil tahlil uchun
            maxOutputTokens: 2048,
            responseMimeType: 'application/json',
          },
        });
        this.logger.warn(
          `⚠️ GEMINI_MODEL_PRO sozlanmagan. ` +
            `TIER 2 (deep audit) uchun Flash model (${flashModelName}) ishlatiladi.`,
        );
      }

      this.isConfigured = true;
      this.logger.log(
        `✅ Gemini AI moderatsiya ishga tushdi | ` +
          `TIER 1: ${flashModelName} (batch=${this.BATCH_SIZE}) | ` +
          `TIER 2: ${proModelName || flashModelName + ' (fallback)'} (deep audit)`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ Gemini AI ishga tushirishda xatolik: ${error.message}`,
      );
      this.isConfigured = false;
    }
  }

  onModuleDestroy(): void {
    // Qolgan pending messages'ni flush qilish
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // Pending messages'ni clean result bilan resolve qilish
    for (const pending of this.pendingMessages) {
      pending.resolve(this.cleanResult());
    }
    this.pendingMessages = [];
  }

  // ================================================================
  // BITTA XABAR MODERATSIYASI — BatchAccumulator orqali
  // ================================================================

  /**
   * TIER 1: Bitta xabarni moderatsiya qilish.
   *
   * YANGI: BatchAccumulator orqali:
   * 1. Xabar pending queue'ga qo'shiladi
   * 2. 10 ta xabar to'lganda YOKI 3s o'tganda → batch flush
   * 3. Bitta API so'rovda 10 ta xabar tahlil qilinadi
   * 4. Har bir xabar o'z natijasini oladi (Promise resolve)
   *
   * Natija: 10x kam API so'rov, 10x arzon
   */
  async moderateMessage(text: string): Promise<ModerationResult> {
    if (!this.isConfigured || !this.flashModel) {
      return this.cleanResult();
    }

    // Circuit Breaker tekshiruvi
    if (!this.circuitBreaker.canExecute()) {
      this.logger.debug('🔴 Circuit aktiv — moderatsiya skip');
      return this.cleanResult();
    }

    if (!text || text.trim().length < 2) {
      return this.cleanResult();
    }

    // BatchAccumulator — Promise orqali natijani kutish
    return new Promise<ModerationResult>((resolve) => {
      this.pendingMessages.push({
        text,
        resolve,
        addedAt: Date.now(),
      });

      // Batch to'ldimi?
      if (this.pendingMessages.length >= this.BATCH_SIZE) {
        void this.flushBatch();
      } else if (!this.flushTimer) {
        // Auto-flush timer boshlash
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          void this.flushBatch();
        }, this.BATCH_FLUSH_TIMEOUT_MS);
      }
    });
  }

  // ================================================================
  // BATCH FLUSH — Accumulated messages'ni Gemini'ga yuborish
  // ================================================================

  private async flushBatch(): Promise<void> {
    if (this.flushing || this.pendingMessages.length === 0) return;

    this.flushing = true;

    // Timer tozalash
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // Batch olish (max BATCH_SIZE)
    const batch = this.pendingMessages.splice(0, this.BATCH_SIZE);

    // Agar hali pending qolsa — yangi timer boshlash
    if (this.pendingMessages.length > 0) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flushBatch();
      }, this.BATCH_FLUSH_TIMEOUT_MS);
    }

    try {
      if (batch.length === 1) {
        // Bitta xabar — single prompt
        const result = await this.executeSingleModeration(batch[0].text);
        batch[0].resolve(result);
      } else {
        // Ko'p xabar — batch prompt
        const results = await this.executeBatchModeration(batch);
        for (let i = 0; i < batch.length; i++) {
          batch[i].resolve(results[i] ?? this.cleanResult());
        }
      }
    } catch {
      // Xatolikda barcha pending'larni clean result bilan resolve
      for (const item of batch) {
        item.resolve(this.cleanResult());
      }
    } finally {
      this.flushing = false;

      // Agar flush vaqtida yangi messages kelgan bo'lsa
      if (this.pendingMessages.length >= this.BATCH_SIZE) {
        // Next tick'da flush — stack overflow oldini olish
        setImmediate(() => void this.flushBatch());
      }
    }
  }

  // ================================================================
  // SINGLE MODERATION — 1 xabar
  // ================================================================

  private async executeSingleModeration(
    text: string,
  ): Promise<ModerationResult> {
    if (!this.flashModel) return this.cleanResult();

    await this.waitForThrottle();
    const prompt = this.buildSinglePrompt(text);

    for (let attempt = 1; attempt <= this.MAX_RETRIES; attempt++) {
      try {
        this.trackRequest();
        const apiStart = performance.now();
        const result = await this.flashModel.generateContent(prompt);
        const apiDuration = performance.now() - apiStart;

        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'success' },
          apiDuration,
        );
        this.circuitBreaker.recordSuccess(apiDuration);

        if (!result.response.candidates?.length) {
          return this.cleanResult();
        }

        return this.parseSingleResponse(result.response.text());
      } catch (error: any) {
        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'error' },
          0,
        );

        if (error?.status === 429 || error?.message?.includes('429')) {
          await this.sleep(this.RATE_LIMIT_WAIT_MS);
          continue;
        }

        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
        } else {
          this.circuitBreaker.recordFailure();
          return this.cleanResult();
        }
      }
    }

    return this.cleanResult();
  }

  // ================================================================
  // BATCH MODERATION — 10 xabar bitta so'rovda
  // ================================================================

  private async executeBatchModeration(
    batch: PendingMessage[],
  ): Promise<ModerationResult[]> {
    if (!this.flashModel) {
      return batch.map(() => this.cleanResult());
    }

    await this.waitForThrottle();

    const inputs: ModerationInput[] = batch.map((item, idx) => ({
      messageId: String(idx),
      text: item.text,
    }));

    const prompt = this.buildBatchPrompt(inputs);

    for (let attempt = 1; attempt <= this.MAX_RETRIES; attempt++) {
      try {
        this.trackRequest();
        const apiStart = performance.now();
        const result = await this.flashModel.generateContent(prompt);
        const apiDuration = performance.now() - apiStart;

        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'success' },
          apiDuration,
        );
        this.circuitBreaker.recordSuccess(apiDuration);

        if (!result.response.candidates?.length) {
          return batch.map(() => this.cleanResult());
        }

        const response = result.response.text();
        return this.parseBatchResponseToArray(response, batch.length);
      } catch (error: any) {
        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'error' },
          0,
        );

        if (error?.status === 429 || error?.message?.includes('429')) {
          await this.sleep(this.RATE_LIMIT_WAIT_MS);
          continue;
        }

        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
        } else {
          this.circuitBreaker.recordFailure();
          return batch.map(() => this.cleanResult());
        }
      }
    }

    return batch.map(() => this.cleanResult());
  }

  // ================================================================
  // LEGACY BATCH API — Eski kodni buzmaslik uchun
  // ================================================================

  /**
   * Legacy batch moderatsiya — eski kodda ishlatilishi mumkin.
   * Ichida BatchAccumulator ishlamaydi, to'g'ridan-to'g'ri API call.
   */
  async moderateBatch(
    messages: ModerationInput[],
  ): Promise<BatchModerationResult[]> {
    if (!this.isConfigured || !this.flashModel || messages.length === 0) {
      return messages.map((m) => ({
        ...this.cleanResult(),
        messageId: m.messageId,
      }));
    }

    if (!this.circuitBreaker.canExecute()) {
      return messages.map((m) => ({
        ...this.cleanResult(),
        messageId: m.messageId,
      }));
    }

    const batch = messages.slice(0, this.BATCH_SIZE);
    await this.waitForThrottle();

    const prompt = this.buildBatchPrompt(batch);

    for (let attempt = 1; attempt <= this.MAX_RETRIES; attempt++) {
      try {
        this.trackRequest();
        const apiStart = performance.now();
        const result = await this.flashModel.generateContent(prompt);
        const apiDuration = performance.now() - apiStart;

        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'success' },
          apiDuration,
        );
        this.circuitBreaker.recordSuccess(apiDuration);

        if (!result.response.candidates?.length) {
          return batch.map((m) => ({
            ...this.cleanResult(),
            messageId: m.messageId,
          }));
        }

        return this.parseBatchResponse(result.response.text(), batch);
      } catch (error: any) {
        if (error?.status === 429 || error?.message?.includes('429')) {
          await this.sleep(this.RATE_LIMIT_WAIT_MS);
          continue;
        }

        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
        } else {
          this.circuitBreaker.recordFailure();
          return batch.map((m) => ({
            ...this.cleanResult(),
            messageId: m.messageId,
          }));
        }
      }
    }

    return batch.map((m) => ({
      ...this.cleanResult(),
      messageId: m.messageId,
    }));
  }

  // ================================================================
  // ANALYSIS SESSION — Chat batch tahlili (SAFE/SUSPICIOUS/VIOLATION)
  // ================================================================

  /**
   * Admin tahlil sessiyasi uchun chatlarni batch skanerlash.
   * Har bir chat uchun: SAFE / SUSPICIOUS / VIOLATION klassifikatsiya.
   *
   * Bu moderateMessage dan farqli — butun chat mazmunini tahlil qiladi,
   * bitta xabar emas. BatchAccumulator ishlatilMAYDI — to'g'ridan-to'g'ri API.
   *
   * @param chats - { roomId, text }[] — har chat'dan yig'ilgan xabarlar
   * @returns ChatAnalysisResult[] — har chat uchun klassifikatsiya
   */
  async analyzeChatsForSession(
    chats: { roomId: string; text: string }[],
  ): Promise<
    {
      roomId: string;
      classification: 'safe' | 'suspicious' | 'violation';
      confidence: number;
      reason: string;
    }[]
  > {
    if (!this.isConfigured || !this.flashModel || chats.length === 0) {
      return chats.map((c) => ({
        roomId: c.roomId,
        classification: 'safe' as const,
        confidence: 0,
        reason: 'AI sozlanmagan',
      }));
    }

    if (!this.circuitBreaker.canExecute()) {
      return chats.map((c) => ({
        roomId: c.roomId,
        classification: 'safe' as const,
        confidence: 0,
        reason: 'Circuit Breaker aktiv',
      }));
    }

    await this.waitForThrottle();

    const prompt = this.buildChatAnalysisPrompt(chats);

    for (let attempt = 1; attempt <= this.MAX_RETRIES; attempt++) {
      try {
        this.trackRequest();
        const apiStart = performance.now();
        const result = await this.flashModel.generateContent(prompt);
        const apiDuration = performance.now() - apiStart;

        this.metrics.geminiLatency.observe(
          { model: 'flash', status: 'success' },
          apiDuration,
        );
        this.circuitBreaker.recordSuccess(apiDuration);

        if (!result.response.candidates?.length) {
          return chats.map((c) => ({
            roomId: c.roomId,
            classification: 'safe' as const,
            confidence: 0,
            reason: 'AI javob bermadi',
          }));
        }

        return this.parseChatAnalysisResponse(result.response.text(), chats);
      } catch (error: any) {
        if (error?.status === 429 || error?.message?.includes('429')) {
          await this.sleep(this.RATE_LIMIT_WAIT_MS);
          continue;
        }

        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
        } else {
          this.circuitBreaker.recordFailure();
          return chats.map((c) => ({
            roomId: c.roomId,
            classification: 'safe' as const,
            confidence: 0,
            reason: `API xatolik: ${error.message}`,
          }));
        }
      }
    }

    return chats.map((c) => ({
      roomId: c.roomId,
      classification: 'safe' as const,
      confidence: 0,
      reason: 'Barcha urinishlar muvaffaqiyatsiz',
    }));
  }

  /** Chat analysis prompt — 50 chatni birga tahlil */
  private buildChatAnalysisPrompt(
    chats: { roomId: string; text: string }[],
  ): string {
    const chatList = chats
      .map(
        (c, i) =>
          `[${i}] ROOM: ${c.roomId}\nXABARLAR:\n${c.text.slice(0, 2000)}`,
      )
      .join('\n\n---\n\n');

    return `Sen professional kontent moderatsiya AI assistantsan.
Admin tahlil sessiyasida ${chats.length} ta chat suhbatni tahlil qil.

Har bir chat uchun umumiy klassifikatsiya ber:
- safe: Toza, qoidabuzarlik yo'q
- suspicious: Shubhali — admin ko'rib chiqishi kerak
- violation: Aniq qoidabuzarlik — zudlik bilan chora kerak

CHATLAR:

${chatList}

JSON array formatda javob ber:
[
  {
    "roomId": "...",
    "classification": "safe" | "suspicious" | "violation",
    "confidence": 0.0-1.0,
    "reason": "qisqacha tushuntirish (o'zbek tilida)"
  }
]

MUHIM: Faqat ANIQ buzilish bo'lsa "violation", shubhali bo'lsa "suspicious", boshqa hollarda "safe".`;
  }

  /** Chat analysis response parser */
  private parseChatAnalysisResponse(
    response: string,
    chats: { roomId: string; text: string }[],
  ): {
    roomId: string;
    classification: 'safe' | 'suspicious' | 'violation';
    confidence: number;
    reason: string;
  }[] {
    try {
      const cleaned = response
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      if (!Array.isArray(parsed)) {
        return chats.map((c) => ({
          roomId: c.roomId,
          classification: 'safe' as const,
          confidence: 0,
          reason: 'Parse xatolik',
        }));
      }

      const resultMap = new Map<string, any>();
      for (const item of parsed) {
        if (item.roomId) {
          resultMap.set(item.roomId, item);
        }
      }

      return chats.map((c) => {
        const item = resultMap.get(c.roomId);
        if (!item) {
          return {
            roomId: c.roomId,
            classification: 'safe' as const,
            confidence: 0,
            reason: 'Natija topilmadi',
          };
        }

        const validClassifications = ['safe', 'suspicious', 'violation'];
        const classification = validClassifications.includes(
          item.classification,
        )
          ? (item.classification as 'safe' | 'suspicious' | 'violation')
          : 'safe';

        return {
          roomId: c.roomId,
          classification,
          confidence: Math.min(1, Math.max(0, Number(item.confidence) || 0)),
          reason: String(item.reason || ''),
        };
      });
    } catch {
      return chats.map((c) => ({
        roomId: c.roomId,
        classification: 'safe' as const,
        confidence: 0,
        reason: 'Parse xatolik',
      }));
    }
  }

  // ================================================================
  // TIER 2: ADMIN DEEP AUDIT — gemini-1.5-pro
  // ================================================================

  async deepAudit(text: string, context?: string): Promise<DeepAuditResult> {
    if (!this.isConfigured || !this.proModel) {
      return this.defaultDeepAuditResult('AI sozlanmagan');
    }

    if (!this.circuitBreaker.canExecute()) {
      return this.defaultDeepAuditResult('Circuit Breaker aktiv');
    }

    await this.waitForThrottle();

    const prompt = this.buildDeepAuditPrompt(text, context);

    for (let attempt = 1; attempt <= this.MAX_RETRIES; attempt++) {
      try {
        this.trackRequest();
        const apiStart = performance.now();
        const result = await this.proModel.generateContent(prompt);
        const apiDuration = performance.now() - apiStart;

        this.metrics.geminiLatency.observe(
          { model: 'pro', status: 'success' },
          apiDuration,
        );
        this.circuitBreaker.recordSuccess(apiDuration);

        if (!result.response.candidates?.length) {
          return this.defaultDeepAuditResult(
            'AI javob bermadi (safety filter)',
          );
        }

        return this.parseDeepAuditResponse(result.response.text());
      } catch (error: any) {
        if (error?.status === 429 || error?.message?.includes('429')) {
          await this.sleep(this.RATE_LIMIT_WAIT_MS);
          continue;
        }

        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
        } else {
          this.circuitBreaker.recordFailure();
          return this.defaultDeepAuditResult(`API xatolik: ${error.message}`);
        }
      }
    }

    return this.defaultDeepAuditResult('Barcha urinishlar muvaffaqiyatsiz');
  }

  // ================================================================
  // PROMPT YARATISH
  // ================================================================

  private buildSinglePrompt(text: string): string {
    return `Sen chat xabarlarini moderatsiya qiluvchi AI assistantsan.

Quyidagi xabarni tahlil qil va qoidabuzarlik bor-yo'qligini aniqlash:

XABAR: "${text}"

Qoidabuzarlik kategoriyalari:
- insult: Shaxsga qaratilgan haqorat, kamsitish
- profanity: Yomon so'zlar, vulgar ifodalar, behayolik
- threat: Jismoniy tahdid, zo'ravonlikka chaqirish
- hate_speech: Irqiy, diniy, jinsiy, millatchilik asosidagi nafrat
- spam: Reklama, takroriy spam xabarlar
- security: Shaxsiy ma'lumot so'rash, fishing urinishi
- other: Yuqoridagilarga kirmagan boshqa qoidabuzarlik
- clean: Qoidabuzarlik yo'q

MUHIM QOIDALAR:
1. Faqat ANIQ qoidabuzarlik bo'lganda flag qil.
2. Oddiy suhbat, hazil yoki noaniq xabarlarni flag QILMA.
3. confidence 0.7 dan past bo'lsa, flag QILMA.
4. Natijani FAQAT JSON formatda qaytar.

JSON format:
{
  "flagged": boolean,
  "category": "insult" | "profanity" | "threat" | "hate_speech" | "spam" | "security" | "other" | "clean",
  "confidence": 0.0-1.0,
  "reason": "qisqacha tushuntirish (o'zbek tilida)",
  "suggestedWarning": "foydalanuvchiga yuboriladigan ogohlantirish matni (o'zbek tilida)"
}`;
  }

  private buildBatchPrompt(messages: ModerationInput[]): string {
    const messageList = messages
      .map((m, i) => `[${i}] ID: ${m.messageId}\nMatn: "${m.text}"`)
      .join('\n\n');

    return `Sen chat xabarlarini moderatsiya qiluvchi AI assistantsan.

Quyidagi ${messages.length} ta xabarni tahlil qil:

${messageList}

Qoidabuzarlik kategoriyalari:
- insult: Shaxsga qaratilgan haqorat
- profanity: Yomon so'zlar, vulgar ifodalar
- threat: Jismoniy tahdid, zo'ravonlik
- hate_speech: Irqiy, diniy, jinsiy nafrat
- spam: Reklama, spam
- security: Shaxsiy ma'lumot so'rash, fishing
- other: Boshqa qoidabuzarlik
- clean: Qoidabuzarlik yo'q

MUHIM: Faqat ANIQ qoidabuzarlik bo'lganda flag qil. confidence 0.7 dan past = flag QILMA.

JSON array format (har bir xabar uchun):
[
  {
    "messageId": "...",
    "flagged": boolean,
    "category": "...",
    "confidence": 0.0-1.0,
    "reason": "tushuntirish (o'zbek tilida)",
    "suggestedWarning": "ogohlantirish (o'zbek tilida)"
  }
]`;
  }

  private buildDeepAuditPrompt(text: string, context?: string): string {
    const contextSection = context
      ? `\nQO'SHIMCHA KONTEKST:\n${context}\n`
      : '';

    return `Sen professional kontent moderatsiya mutaxassisiisan.
Admin so'rovi bo'yicha quyidagi xabarni CHUQUR tahlil qil.

XABAR: "${text}"
${contextSection}
Tahlil qilish kerak bo'lgan jihatlar:
1. Xabar mazumni va niyati
2. Kontekst — kimga, qanday vaziyatda yozilgan bo'lishi mumkin
3. Yashirin ma'no, sub-text, passive-aggressive ifodalar
4. Jamoa qoidalariga mos kelishi

Kategoriyalar: insult, profanity, threat, hate_speech, spam, security, other, clean

Xavf darajalari:
- low: Engil qoidabuzarlik yoki shubhali, lekin zararsiz
- medium: Aniq qoidabuzarlik, ogohlantirish kerak
- high: Jiddiy qoidabuzarlik — harakatlar kerak
- critical: Zudlik bilan harakatlar kerak (tahdid, xavfsizlik)

JSON formatda javob ber:
{
  "flagged": boolean,
  "category": "...",
  "confidence": 0.0-1.0,
  "detailedAnalysis": "Batafsil tahlil (3-5 gap, o'zbek tilida)",
  "severityLevel": "low" | "medium" | "high" | "critical",
  "recommendations": ["tavsiya 1", "tavsiya 2", ...],
  "contextAnalysis": "Kontekst tahlili (o'zbek tilida)",
  "suggestedWarning": "Foydalanuvchiga ogohlantirish matni (o'zbek tilida)"
}`;
  }

  // ================================================================
  // JAVOB PARSING
  // ================================================================

  private parseSingleResponse(response: string): ModerationResult {
    try {
      const cleaned = response
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      return {
        flagged: parsed.flagged === true && (parsed.confidence ?? 0) >= 0.7,
        category: this.validateCategory(parsed.category),
        confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0)),
        reason: String(parsed.reason || 'AI tahlil natijasi'),
        suggestedWarning: String(
          parsed.suggestedWarning ||
            'Sizning xabaringiz jamoa qoidalariga zid deb topildi.',
        ),
      };
    } catch {
      this.logger.warn(
        `⚠️ AI javobini parse xatolik: ${response.slice(0, 200)}`,
      );
      return this.cleanResult();
    }
  }

  /**
   * Batch natijasini ModerationResult[] ga aylantirish.
   * (BatchAccumulator internal flush uchun — messageId emas, index based)
   */
  private parseBatchResponseToArray(
    response: string,
    expectedCount: number,
  ): ModerationResult[] {
    try {
      const cleaned = response
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      if (!Array.isArray(parsed)) {
        return Array(expectedCount)
          .fill(null)
          .map(() => this.cleanResult());
      }

      const results: ModerationResult[] = [];
      for (let i = 0; i < expectedCount; i++) {
        const item = parsed[i];
        if (!item) {
          results.push(this.cleanResult());
          continue;
        }
        results.push({
          flagged: item.flagged === true && (item.confidence ?? 0) >= 0.7,
          category: this.validateCategory(item.category),
          confidence: Math.min(1, Math.max(0, Number(item.confidence) || 0)),
          reason: String(item.reason || 'AI tahlil natijasi'),
          suggestedWarning: String(
            item.suggestedWarning ||
              'Sizning xabaringiz jamoa qoidalariga zid deb topildi.',
          ),
        });
      }
      return results;
    } catch {
      return Array(expectedCount)
        .fill(null)
        .map(() => this.cleanResult());
    }
  }

  /** Legacy batch parse — messageId bilan */
  private parseBatchResponse(
    response: string,
    inputs: ModerationInput[],
  ): BatchModerationResult[] {
    try {
      const cleaned = response
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      if (!Array.isArray(parsed)) {
        return inputs.map((m) => ({
          ...this.cleanResult(),
          messageId: m.messageId,
        }));
      }

      const resultMap = new Map<string, any>();
      for (const item of parsed) {
        if (item.messageId) {
          resultMap.set(item.messageId, item);
        }
      }

      return inputs.map((input) => {
        const item = resultMap.get(input.messageId);
        if (!item) {
          return { ...this.cleanResult(), messageId: input.messageId };
        }
        return {
          messageId: input.messageId,
          flagged: item.flagged === true && (item.confidence ?? 0) >= 0.7,
          category: this.validateCategory(item.category),
          confidence: Math.min(1, Math.max(0, Number(item.confidence) || 0)),
          reason: String(item.reason || 'AI tahlil natijasi'),
          suggestedWarning: String(
            item.suggestedWarning ||
              'Sizning xabaringiz jamoa qoidalariga zid deb topildi.',
          ),
        };
      });
    } catch {
      return inputs.map((m) => ({
        ...this.cleanResult(),
        messageId: m.messageId,
      }));
    }
  }

  private parseDeepAuditResponse(response: string): DeepAuditResult {
    try {
      const cleaned = response
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      const severityValid = ['low', 'medium', 'high', 'critical'];

      return {
        flagged: parsed.flagged === true,
        category: this.validateCategory(parsed.category),
        confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0)),
        detailedAnalysis: String(
          parsed.detailedAnalysis || 'Tahlil mavjud emas',
        ),
        severityLevel: severityValid.includes(parsed.severityLevel)
          ? parsed.severityLevel
          : 'low',
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations.map(String)
          : ['Tavsiya mavjud emas'],
        contextAnalysis: String(
          parsed.contextAnalysis || 'Kontekst tahlil qilinmadi',
        ),
        suggestedWarning: String(
          parsed.suggestedWarning ||
            'Sizning xabaringiz jamoa qoidalariga zid deb topildi.',
        ),
        modelUsed:
          this.configService.get<string>('GEMINI_MODEL_PRO') ||
          this.configService.get<string>('GEMINI_MODEL_FLASH') ||
          'gemini-2.0-flash',
      };
    } catch {
      return this.defaultDeepAuditResult('Javob parse xatoligi');
    }
  }

  // ================================================================
  // THROTTLING
  // ================================================================

  private async waitForThrottle(): Promise<void> {
    const now = Date.now();

    if (now - this.minuteStartTime > 60_000) {
      this.currentMinuteRequests = 0;
      this.minuteStartTime = now;
    }

    if (this.currentMinuteRequests >= this.MAX_RPM) {
      const waitTime = 60_000 - (now - this.minuteStartTime) + 1000;
      await this.sleep(waitTime);
      this.currentMinuteRequests = 0;
      this.minuteStartTime = Date.now();
    }

    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.MIN_INTERVAL_MS) {
      await this.sleep(this.MIN_INTERVAL_MS - elapsed);
    }
  }

  private trackRequest(): void {
    this.lastRequestTime = Date.now();
    this.currentMinuteRequests++;
  }

  // ================================================================
  // YORDAMCHI METODLAR
  // ================================================================

  private validateCategory(category: string): ModerationResult['category'] {
    const valid = [
      'insult',
      'profanity',
      'threat',
      'hate_speech',
      'spam',
      'security',
      'other',
      'clean',
    ];
    return valid.includes(category)
      ? (category as ModerationResult['category'])
      : 'other';
  }

  private cleanResult(): ModerationResult {
    return {
      flagged: false,
      category: 'clean',
      confidence: 0,
      reason: '',
      suggestedWarning: '',
    };
  }

  private defaultDeepAuditResult(reason: string): DeepAuditResult {
    return {
      flagged: false,
      category: 'clean',
      confidence: 0,
      detailedAnalysis: reason,
      severityLevel: 'low',
      recommendations: [],
      contextAnalysis: '',
      suggestedWarning: '',
      modelUsed: 'none',
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  getIsConfigured(): boolean {
    return this.isConfigured;
  }

  getCircuitBreakerStats() {
    return this.circuitBreaker.getStats();
  }
}
