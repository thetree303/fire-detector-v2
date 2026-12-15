import { Controller, Get, Param, Query } from '@nestjs/common';
import { IncidentsService } from './incidents.service.js';

@Controller('api/incidents')
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  list(
    @Query('status') status?: string,
    @Query('incident_type') incident_type?: string,
    @Query('page') page?: string,
    @Query('page_size') page_size?: string,
  ) {
    return this.incidentsService.listIncidents({ status, incident_type, page, page_size });
  }

  @Get(':id')
  getDetail(@Param('id') id: string) {
    return this.incidentsService.getIncidentDetail(id);
  }
}
