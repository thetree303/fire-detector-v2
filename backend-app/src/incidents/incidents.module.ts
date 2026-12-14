import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from './incident.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Incident])],
  exports: [TypeOrmModule],
})
export class IncidentsModule {}
