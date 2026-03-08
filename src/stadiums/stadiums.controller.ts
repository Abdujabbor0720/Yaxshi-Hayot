import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  ParseUUIDPipe,
  ParseIntPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiQuery,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { StadiumsService } from './stadiums.service.js';
import { StadiumCountersService } from './stadium-counters.service.js';
import {
  CreateStadiumDto,
  UpdateStadiumDto,
  StadiumQueryDto,
  StadiumSearchDto,
  NearbyStadiumsDto,
  CreateCallLogDto,
} from './dto/index.js';
import { Auth, CurrentUser } from '../common/decorators/index.js';
import { User } from '../users/entities/user.entity.js';

@ApiTags('Stadiums - Stadionlar')
@ApiBearerAuth('access-token')
@Controller('stadiums')
export class StadiumsController {
  constructor(
    private readonly stadiumsService: StadiumsService,
    private readonly stadiumCountersService: StadiumCountersService,
  ) {}

  // ================================================================
  // YARATISH
  // ================================================================

  @Post()
  @Auth()
  @ApiOperation({
    summary: 'Yangi stadion yaratish',
    description:
      "Autentifikatsiya qilingan foydalanuvchi yangi stadion e'lonini yaratadi. Koordinatalar berilsa, PostGIS location avtomatik yaratiladi va reverse geocoding ishlaydi.",
  })
  @ApiBody({ type: CreateStadiumDto })
  @ApiResponse({
    status: 201,
    description: 'Stadion muvaffaqiyatli yaratildi',
    schema: {
      example: {
        id: 'uuid',
        name: 'Champions Arena',
        description: 'Professional futbol stadioni',
        address: 'Toshkent, Yunusobod tumani',
        pricePerHour: 200000,
        latitude: 41.311081,
        longitude: 69.240562,
        grassType: 'artificial',
        amenities: { hasShower: true, hasLighting: true, hasParking: true },
        fieldWidth: 25.0,
        fieldLength: 45.0,
        openTime: '06:00',
        closeTime: '23:00',
        regionId: 1,
        districtId: 5,
        averageRating: 0,
        isActive: true,
      },
    },
  })
  async create(
    @CurrentUser() user: User,
    @Body() createStadiumDto: CreateStadiumDto,
  ) {
    return this.stadiumsService.create(user.id, createStadiumDto);
  }

  // ================================================================
  // QIDIRUV ENDPOINTLARI (static routelar birinchi)
  // ================================================================

  @Get('search')
  @ApiOperation({
    summary: 'Kengaytirilgan stadion qidiruvi (Geo-Spatial + Multi-Criteria)',
    description: `
Geo-spatial radius qidiruv (PostGIS ST_DWithin), narx diapazoni, sig'im,
o't turi, qulayliklar (dush, parking, yoritish), viloyat/tuman filter,
mavjudlik tekshiruvi (TimeSlot), matn qidiruvi.

**Geo-spatial qidiruv:** lat + lng + radiusKm parametrlari bilan.
**Saralash:** distance (faqat geo), price_asc, price_desc, rating_desc, newest.
**Mavjudlik:** date + startTime + endTime parametrlari bilan.
    `,
  })
  @ApiResponse({
    status: 200,
    description: "Qidiruv natijalari (sahifalangan, masofa ma'lumoti bilan)",
    schema: {
      example: {
        data: [
          {
            id: 'uuid',
            name: 'Champions Arena',
            pricePerHour: 200000,
            latitude: 41.311081,
            longitude: 69.240562,
            distanceMeters: 1250,
            distanceKm: 1.3,
            grassType: 'artificial',
            amenities: { hasShower: true, hasLighting: true },
            region: { id: 1, name: 'Toshkent shahri' },
            district_rel: { id: 5, name: 'Yunusobod' },
          },
        ],
        meta: {
          total: 150,
          limit: 20,
          hasNextPage: true,
          nextCursor: 'eyJyYXRpbmciOjQuNX0=',
          hasRanking: true,
        },
      },
    },
  })
  async advancedSearch(@Query() dto: StadiumSearchDto) {
    return this.stadiumsService.advancedSearch(dto);
  }

  @Get('nearby')
  @ApiOperation({
    summary: 'Yaqin atrofdagi stadionlar (GPS asosida)',
    description:
      'Foydalanuvchi GPS koordinatalari asosida eng yaqin stadionlarni topish. PostGIS ST_DistanceSphere → masofa hisoblash.',
  })
  @ApiResponse({
    status: 200,
    description: "Yaqin stadionlar ro'yxati (masofa bilan)",
    schema: {
      example: [
        {
          stadium: {
            id: 'uuid',
            name: 'Champions Arena',
            pricePerHour: 200000,
          },
          distanceMeters: 850,
          distanceKm: 0.9,
        },
      ],
    },
  })
  async findNearby(@Query() dto: NearbyStadiumsDto) {
    return this.stadiumsService.findNearby(dto);
  }

  @Get('regions')
  @ApiOperation({
    summary: "Barcha viloyatlar ro'yxati",
    description:
      "O'zbekiston viloyatlari — dropdown/select uchun. Keshlanadi (15 daqiqa).",
  })
  @ApiResponse({
    status: 200,
    description: "Viloyatlar ro'yxati",
    schema: {
      example: [
        { id: 1, name: 'Toshkent shahri', slug: 'toshkent-shahri' },
        { id: 2, name: 'Toshkent viloyati', slug: 'toshkent-viloyati' },
      ],
    },
  })
  async findAllRegions() {
    return this.stadiumsService.findAllRegions();
  }

  @Get('districts/:regionId')
  @ApiOperation({
    summary: 'Viloyat ichidagi tumanlar',
    description:
      "Region ID bo'yicha tumanlar ro'yxati — dropdown/select uchun.",
  })
  @ApiParam({ name: 'regionId', description: 'Viloyat ID', type: Number })
  @ApiResponse({
    status: 200,
    description: "Tumanlar ro'yxati",
    schema: {
      example: [
        { id: 1, name: 'Yunusobod tumani', slug: 'yunusobod', regionId: 1 },
        { id: 2, name: 'Chilonzor tumani', slug: 'chilonzor', regionId: 1 },
      ],
    },
  })
  async findDistrictsByRegion(
    @Param('regionId', ParseIntPipe) regionId: number,
  ) {
    return this.stadiumsService.findDistrictsByRegion(regionId);
  }

  @Get('geocode/reverse')
  @ApiOperation({
    summary: 'Reverse Geocoding — koordinatadan manzil aniqlash',
    description:
      "Xaritadan nuqta tanlaganda manzilni avtomatik to'ldirish. Nominatim (OpenStreetMap) API orqali.",
  })
  @ApiQuery({
    name: 'lat',
    type: Number,
    description: 'Latitude',
    example: 41.311081,
  })
  @ApiQuery({
    name: 'lng',
    type: Number,
    description: 'Longitude',
    example: 69.240562,
  })
  @ApiResponse({
    status: 200,
    description: "Manzil ma'lumotlari",
    schema: {
      example: {
        displayName: "Ahmad Donish ko'chasi, Yunusobod tumani, Toshkent",
        region: 'Toshkent shahri',
        district: 'Yunusobod tumani',
        city: 'Toshkent',
        street: "Ahmad Donish ko'chasi",
        countryCode: 'uz',
      },
    },
  })
  async reverseGeocode(@Query('lat') lat: number, @Query('lng') lng: number) {
    return this.stadiumsService.reverseGeocode(Number(lat), Number(lng));
  }

  // ================================================================
  // CALL LOG — Telefon qo'ng'iroq logi
  // ================================================================

  @Post(':id/call-log')
  @Auth()
  @ApiOperation({
    summary: "Stadion telefon raqamini olish (qo'ng'iroq qayd qilinadi)",
    description: `Stadion telefon raqamini qaytaradi va qo'ng'iroqni log qiladi.
    Redis HINCRBY real-time counter + PostgreSQL persistent log.
    Stadion egasi analytics uchun qo'ng'iroqlar tarixini ko'rishi mumkin.`,
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiBody({ type: CreateCallLogDto, required: false })
  @ApiResponse({
    status: 201,
    description: "Telefon raqami va qo'ng'iroqlar soni",
    schema: {
      example: {
        contactPhone: '+998901234567',
        stadiumName: 'Champions Arena',
        totalCalls: 156,
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Stadion topilmadi' })
  async logCall(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Req() req: any,
    @Body() _dto?: CreateCallLogDto,
  ) {
    return this.stadiumsService.logCallAndGetPhone(
      id,
      user.id,
      req.ip,
      req.headers?.['user-agent'],
    );
  }

  @Get(':id/call-logs')
  @Auth()
  @ApiOperation({
    summary: "Stadion qo'ng'iroqlar tarixi (faqat stadion egasi)",
    description:
      "Stadion egasi o'z stadioniga kelgan qo'ng'iroqlar tarixini ko'rishi mumkin.",
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({
    status: 200,
    description: "Qo'ng'iroqlar tarixi (sahifalangan)",
  })
  @ApiResponse({
    status: 403,
    description: "Faqat stadion egasi ko'rishi mumkin",
  })
  async getCallLogs(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.stadiumsService.getCallLogs(
      id,
      user.id,
      page || 1,
      limit || 20,
    );
  }

  @Get(':id/counters')
  @ApiOperation({
    summary: "Stadion statistika counter'lari",
    description: `Real-time ko'rishlar, qo'ng'iroqlar va saqlashlar soni.
Redis HyperLogLog (unique views) + HINCRBY (raw counts).
Public endpoint — auth talab qilinmaydi.`,
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiResponse({
    status: 200,
    description: "Counter'lar",
    schema: {
      example: {
        viewsTotal: 15420,
        viewsUnique: 8930,
        viewsTodayUnique: 156,
        callsTotal: 342,
        savesCount: 89,
      },
    },
  })
  async getCounters(@Param('id', ParseUUIDPipe) id: string) {
    return this.stadiumCountersService.getCounters(id);
  }

  // ================================================================
  // CRUD ENDPOINTLARI
  // ================================================================

  @Get()
  @ApiOperation({
    summary: "Barcha stadionlar ro'yxati",
    description:
      "Shahar, tuman bo'yicha filter va narx/reyting bo'yicha saralash",
  })
  @ApiResponse({
    status: 200,
    description: "Stadionlar ro'yxati (sahifalangan)",
  })
  async findAll(@Query() query: StadiumQueryDto) {
    return this.stadiumsService.findAll(query);
  }

  @Get('my')
  @Auth()
  @ApiOperation({
    summary: 'Mening stadionlarim',
    description: "Joriy foydalanuvchiga tegishli stadionlar ro'yxati",
  })
  @ApiResponse({ status: 200, description: "Mening stadionlarim ro'yxati" })
  async findMyStadiums(
    @CurrentUser() user: User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.stadiumsService.findByOwner(user.id, page || 1, limit || 20);
  }

  @Get(':id')
  @ApiOperation({
    summary: "Stadion ma'lumotlarini olish",
    description:
      "ID bo'yicha stadionning to'liq ma'lumotlari (region, district, amenities bilan). Ko'rish avtomatik qayd qilinadi (HyperLogLog).",
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: "Stadion ma'lumotlari" })
  @ApiResponse({ status: 404, description: 'Stadion topilmadi' })
  async findOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    const stadium = await this.stadiumsService.findOne(id);

    // View tracking — async, javobni kutmaymiz
    const viewerId = req.user?.id || req.ip || 'anonymous';
    this.stadiumCountersService.trackView(id, viewerId).catch(() => {});

    return stadium;
  }

  @Patch(':id')
  @Auth()
  @ApiOperation({
    summary: 'Stadionni tahrirlash (faqat egasi)',
    description:
      "Stadion egasi stadion ma'lumotlarini yangilashi mumkin. Koordinatalar o'zgarsa, PostGIS location ham yangilanadi.",
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiBody({ type: UpdateStadiumDto })
  @ApiResponse({ status: 200, description: 'Stadion yangilandi' })
  @ApiResponse({ status: 403, description: 'Ruxsat berilmadi' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() updateStadiumDto: UpdateStadiumDto,
  ) {
    return this.stadiumsService.update(id, user.id, updateStadiumDto);
  }

  @Delete(':id')
  @Auth()
  @ApiOperation({
    summary: "Stadionni o'chirish (faqat egasi)",
    description: 'Stadionni nofaol qilish (soft delete)',
  })
  @ApiParam({ name: 'id', description: 'Stadion UUID' })
  @ApiResponse({ status: 200, description: "Stadion o'chirildi" })
  @ApiResponse({ status: 403, description: 'Ruxsat berilmadi' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ) {
    return this.stadiumsService.remove(id, user.id);
  }
}
