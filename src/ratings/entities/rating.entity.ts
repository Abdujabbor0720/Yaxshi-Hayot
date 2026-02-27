import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { Stadium } from '../../stadiums/entities/stadium.entity.js';

@Entity('ratings')
@Unique(['userId', 'stadiumId'])
export class Rating {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'smallint' })
  score: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToOne(() => User, (user) => user.ratings, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index()
  @Column()
  userId: string;

  @ManyToOne(() => Stadium, (stadium) => stadium.ratings, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'stadiumId' })
  stadium: Stadium;

  @Index()
  @Column()
  stadiumId: string;
}
