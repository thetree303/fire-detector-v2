import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { IncidentStatus, IncidentType } from './enums/incident.enum.js';
import { Incident } from './incident.entity.js';

@Injectable()
export class IncidentsService {
  constructor(
    @InjectRepository(Incident) private readonly incidentsRepo: Repository<Incident>,
    @InjectRepository(DeviceCommand) private readonly commandsRepo: Repository<DeviceCommand>,
  ) {}

  async listIncidents(query: {
    status?: string;
    incident_type?: string;
    page?: string;
    page_size?: string;
  }) {
    const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.page_size ?? '20', 10) || 20));

    const where: Partial<Pick<Incident, 'status' | 'incidentType'>> = {};
    if (query.status) {
      if (query.status !== IncidentStatus.OPEN && query.status !== IncidentStatus.CLOSED) {
        throw new BadRequestException({
          error: { code: 'INVALID_QUERY', message: 'status must be OPEN or CLOSED' },
        });
      }
      where.status = query.status;
    }
    if (query.incident_type) {
      if (
        query.incident_type !== IncidentType.FIRE &&
        query.incident_type !== IncidentType.GAS_LEAK
      ) {
        throw new BadRequestException({
          error: { code: 'INVALID_QUERY', message: 'incident_type must be FIRE or GAS_LEAK' },
        });
      }
      where.incidentType = query.incident_type;
    }

    const [items, total] = await this.incidentsRepo.findAndCount({
      where,
      order: { startedAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return {
      items: items.map((inc) => this.serializeIncident(inc)),
      total,
      page,
      page_size: pageSize,
    };
  }

  async getIncidentDetail(rawId: string) {
    if (!/^\d+$/.test(rawId)) {
      throw new BadRequestException({
        error: { code: 'INVALID_ID', message: 'incident_id must be a positive integer' },
      });
    }

    const incident = await this.incidentsRepo.findOneBy({ incidentId: rawId });
    if (!incident) {
      throw new NotFoundException({
        error: { code: 'INCIDENT_NOT_FOUND', message: `Incident #${rawId} not found` },
      });
    }

    const endWindow = incident.closedAt ?? new Date();
    const commands = await this.commandsRepo.find({
      where: {
        deviceId: incident.deviceId,
        issuedAt: Between(incident.startedAt, endWindow),
      },
      order: { issuedAt: 'DESC' },
    });

    return {
      incident: this.serializeIncident(incident),
      commands: commands.map((cmd) => ({
        command_id: Number(cmd.commandId),
        device_id: cmd.deviceId,
        issued_by_user_id: cmd.issuedByUserId ? Number(cmd.issuedByUserId) : null,
        command_type: cmd.commandType,
        duration_sec: cmd.durationSec,
        status: cmd.status,
        reject_reason: cmd.rejectReason,
        issued_at: cmd.issuedAt.toISOString(),
        acked_at: cmd.ackedAt ? cmd.ackedAt.toISOString() : null,
      })),
    };
  }

  private serializeIncident(inc: Incident) {
    return {
      incident_id: Number(inc.incidentId),
      device_id: inc.deviceId,
      incident_type: inc.incidentType,
      severity: inc.severity,
      status: inc.status,
      peak_flame: inc.peakFlame,
      peak_smoke: inc.peakSmoke,
      peak_gas: inc.peakGas,
      pump_activated: inc.pumpActivated,
      started_at: inc.startedAt.toISOString(),
      closed_at: inc.closedAt ? inc.closedAt.toISOString() : null,
    };
  }
}
