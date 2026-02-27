import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchService } from './search.service.js';
import { SearchController } from './search.controller.js';
import { User } from '../users/entities/user.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([User, Stadium])],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
