import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../users/enums/user-role.enum.js';
import { DevicesService } from './devices.service.js';
import { CreateDeviceDto } from './dto/create-device.dto.js';
import { ListDevicesQueryDto } from './dto/list-devices-query.dto.js';
import { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
import { UpdateDeviceDto } from './dto/update-device.dto.js';

@Controller('api/devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Get(':id/config')
  getConfig(@Param('id') deviceId: string) {
    return this.devicesService.getDeviceConfig(deviceId);
  }

  @Roles(UserRole.ADMIN)
  @Put(':id/config')
  updateConfig(@Param('id') deviceId: string, @Body() dto: UpdateDeviceConfigDto) {
    return this.devicesService.updateDeviceConfig(deviceId, dto);
  }

  @Roles(UserRole.ADMIN)
  @Get()
  listDevices(@Query() query: ListDevicesQueryDto) {
    return this.devicesService.listDevices(query);
  }

  @Roles(UserRole.ADMIN)
  @Post()
  createDevice(@Body() dto: CreateDeviceDto) {
    return this.devicesService.createDevice(dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id')
  updateDevice(@Param('id') deviceId: string, @Body() dto: UpdateDeviceDto) {
    return this.devicesService.updateDevice(deviceId, dto);
  }

  @Roles(UserRole.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteDevice(@Param('id') deviceId: string) {
    return this.devicesService.deleteDevice(deviceId);
  }
}
