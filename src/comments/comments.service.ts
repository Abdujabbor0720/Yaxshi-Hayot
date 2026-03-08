import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Comment } from './entities/comment.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { CreateCommentDto, UpdateCommentDto } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';
import { StatsService } from '../stats/stats.service.js';

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    private readonly statsService: StatsService,
  ) {}

  async create(
    stadiumId: string,
    userId: string,
    createCommentDto: CreateCommentDto,
  ): Promise<Comment> {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    const comment = this.commentRepository.create({
      content: createCommentDto.content.trim(),
      authorId: userId,
      stadiumId,
    });

    const saved = await this.commentRepository.save(comment);

    // Redis counter yangilash — yangi izoh
    this.statsService.incrCommentsTotal().catch(() => {});

    const result = await this.commentRepository.findOne({
      where: { id: saved.id },
      relations: ['author'],
    });

    return result!;
  }

  async findByStadium(
    stadiumId: string,
    page = 1,
    limit = 20,
  ): Promise<PaginatedResult<Comment>> {
    const skip = (page - 1) * limit;

    const [data, total] = await this.commentRepository.findAndCount({
      where: { stadiumId },
      relations: ['author'],
      select: {
        author: {
          id: true,
          firstName: true,
          lastName: true,
          username: true,
        },
      },
      order: { createdAt: 'DESC' },
      take: limit,
      skip,
    });

    return new PaginatedResult(data, total, page, limit);
  }

  /**
   * Izohni yangilash (faqat muallif)
   */
  async update(
    commentId: string,
    userId: string,
    updateCommentDto: UpdateCommentDto,
  ): Promise<Comment> {
    const comment = await this.commentRepository.findOne({
      where: { id: commentId },
      relations: ['author'],
    });

    if (!comment) {
      throw new NotFoundException('Izoh topilmadi');
    }

    // Faqat muallif o'z izohini tahrirlashi mumkin
    if (comment.authorId !== userId) {
      throw new ForbiddenException(
        "Faqat muallif o'z izohini tahrirlashi mumkin",
      );
    }

    comment.content = updateCommentDto.content.trim();
    return this.commentRepository.save(comment);
  }

  /**
   * Izohni o'chirish:
   * - Izoh muallifi o'z izohini o'chirishi mumkin
   * - Stadion egasi o'z stadionidagi har qanday izohni o'chirishi mumkin
   * - Stadion egasi izohni TAHRIRLASH mumkin EMAS (faqat o'chirish)
   */
  async remove(commentId: string, userId: string) {
    const comment = await this.commentRepository.findOne({
      where: { id: commentId },
      relations: ['stadium'],
    });

    if (!comment) {
      throw new NotFoundException('Izoh topilmadi');
    }

    const isAuthor = comment.authorId === userId;
    const isStadiumOwner = comment.stadium?.ownerId === userId;

    if (!isAuthor && !isStadiumOwner) {
      throw new ForbiddenException(
        "Faqat muallif yoki stadion egasi izohni o'chirishi mumkin",
      );
    }

    await this.commentRepository.remove(comment);

    // Redis counter yangilash — izoh o'chirildi
    this.statsService.decrCommentsTotal().catch(() => {});

    return { message: "Izoh muvaffaqiyatli o'chirildi" };
  }
}
