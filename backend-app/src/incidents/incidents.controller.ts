import { Controller, Get, Param, Query } from '@nestjs/common';
import { ListIncidentsQueryDto } from './dto/list-incidents-query.dto.js';
import { IncidentsService } from './incidents.service.js';

@Controller('api/incidents')
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  list(@Query() query: ListIncidentsQueryDto) {
    return this.incidentsService.listIncidents(query);
  }

  @Get(':id')
  getDetail(@Param('id') id: string) {
    return this.incidentsService.getIncidentDetail(id);
  }
}
