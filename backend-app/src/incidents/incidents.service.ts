import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import type { ListIncidentsQueryDto } from './dto/list-incidents-query.dto.js';
import { Incident } from './incident.entity.js';

@Injectable()
export class IncidentsService {
  constructor(
    @InjectRepository(Incident) private readonly incidentsRepo: Repository<Incident>,
    @InjectRepository(DeviceCommand) private readonly commandsRepo: Repository<DeviceCommand>,
  ) {}

  /** HÀM 1: Liệt kê danh sách sự cố có lọc theo trạng thái/loại và phân trang */
  async listIncidents(query: ListIncidentsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.page_size ?? 20;

    const where: Partial<Pick<Incident, 'status' | 'incidentType' | 'deviceId'>> = {};
    if (query.device_id?.trim()) where.deviceId = query.device_id.trim();
    if (query.status) where.status = query.status;
    if (query.incident_type) where.incidentType = query.incident_type;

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

  /** HÀM 2: Lấy chi tiết một sự cố kèm danh sách lệnh điều khiển phát sinh trong thời gian sự cố */
  async getIncidentDetail(rawId: string) {
    if (!/^\d+$/.test(rawId)) {
      throw new BadRequestException({
        code: 'INVALID_ID',
        message: 'incident_id must be a positive integer',
      });
    }

    const incident = await this.incidentsRepo.findOneBy({ incidentId: rawId });
    if (!incident) {
      throw new NotFoundException({
        code: 'INCIDENT_NOT_FOUND',
        message: `Incident #${rawId} not found`,
      });
    }

    const endWindow = incident.closedAt ?? new Date();
    const commands = await this.commandsRepo.find({
      where: {
        deviceId: incident.deviceId,
        issuedAt: Between(incident.startedAt, endWindow),
      },
      relations: { issuedByUser: true },
      order: { issuedAt: 'DESC' },
    });

    return {
      incident: this.serializeIncident(incident),
      commands: commands.map((cmd) => ({
        command_id: Number(cmd.commandId),
        device_id: cmd.deviceId,
        issued_by_user_id: cmd.issuedByUserId ? Number(cmd.issuedByUserId) : null,
        issued_by_username: cmd.issuedByUser?.username ?? null,
        issued_by_full_name: cmd.issuedByUser?.fullName ?? null,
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
      trigger_source: inc.triggerSource,
      peak_flame: inc.peakFlame,
      peak_gas: inc.peakGas,
      pump_activated: inc.pumpActivated,
      started_at: inc.startedAt.toISOString(),
      closed_at: inc.closedAt ? inc.closedAt.toISOString() : null,
    };
  }
}
