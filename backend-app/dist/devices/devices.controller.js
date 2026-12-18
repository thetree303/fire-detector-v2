var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../users/enums/user-role.enum.js';
import { DevicesService } from './devices.service.js';
import { CreateDeviceDto } from './dto/create-device.dto.js';
import { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
let DevicesController = class DevicesController {
    devicesService;
    constructor(devicesService) {
        this.devicesService = devicesService;
    }
    getConfig(deviceId) {
        return this.devicesService.getDeviceConfig(deviceId);
    }
    updateConfig(deviceId, dto) {
        return this.devicesService.updateDeviceConfig(deviceId, dto);
    }
    listDevices() {
        return this.devicesService.listDevices();
    }
    createDevice(dto) {
        return this.devicesService.createDevice(dto);
    }
    deleteDevice(deviceId) {
        return this.devicesService.deleteDevice(deviceId);
    }
};
__decorate([
    Get(':id/config'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "getConfig", null);
__decorate([
    Roles(UserRole.ADMIN),
    Put(':id/config'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateDeviceConfigDto]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "updateConfig", null);
__decorate([
    Roles(UserRole.ADMIN),
    Get(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "listDevices", null);
__decorate([
    Roles(UserRole.ADMIN),
    Post(),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateDeviceDto]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "createDevice", null);
__decorate([
    Roles(UserRole.ADMIN),
    Delete(':id'),
    HttpCode(HttpStatus.NO_CONTENT),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "deleteDevice", null);
DevicesController = __decorate([
    Controller('api/devices'),
    __metadata("design:paramtypes", [DevicesService])
], DevicesController);
export { DevicesController };
//# sourceMappingURL=devices.controller.js.map