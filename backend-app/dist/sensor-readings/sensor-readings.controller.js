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
import { Controller, Get, Param, Query } from '@nestjs/common';
import { SensorReadingsService } from './sensor-readings.service.js';
let SensorReadingsController = class SensorReadingsController {
    sensorReadingsService;
    constructor(sensorReadingsService) {
        this.sensorReadingsService = sensorReadingsService;
    }
    getReadings(deviceId, limit, from, to) {
        return this.sensorReadingsService.getDeviceReadings(deviceId, { limit, from, to });
    }
};
__decorate([
    Get(':id/readings'),
    __param(0, Param('id')),
    __param(1, Query('limit')),
    __param(2, Query('from')),
    __param(3, Query('to')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String]),
    __metadata("design:returntype", void 0)
], SensorReadingsController.prototype, "getReadings", null);
SensorReadingsController = __decorate([
    Controller('api/devices'),
    __metadata("design:paramtypes", [SensorReadingsService])
], SensorReadingsController);
export { SensorReadingsController };
//# sourceMappingURL=sensor-readings.controller.js.map