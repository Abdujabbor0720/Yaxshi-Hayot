import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';

@Entity('comments')
export class Comment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  content: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToOne(() => User, (user) => user.comments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'authorId' })
  author: User;

  @Index()
  @Column()
  authorId: string;

  @ManyToOne(() => Stadium, (stadium) => stadium.comments, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'stadiumId' })
  stadium: Stadium;

  @Index()
  @Column()
  stadiumId: string;
}
