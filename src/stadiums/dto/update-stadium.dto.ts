import { PartialType } from '@nestjs/swagger';
import { CreateStadiumDto } from './create-stadium.dto.js';

export class UpdateStadiumDto extends PartialType(CreateStadiumDto) {}
