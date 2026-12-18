var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsInt, Max, Min } from 'class-validator';
export class UpdateDeviceConfigDto {
    flame_trigger_level;
    smoke_threshold;
    gas_threshold;
    confirm_cycles_n;
    max_pump_duration_sec;
    pump_hold_sec;
}
__decorate([
    IsInt(),
    Min(500),
    Max(4000),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "flame_trigger_level", void 0);
__decorate([
    IsInt(),
    Min(300),
    Max(4000),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "smoke_threshold", void 0);
__decorate([
    IsInt(),
    Min(300),
    Max(4000),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "gas_threshold", void 0);
__decorate([
    IsInt(),
    Min(3),
    Max(20),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "confirm_cycles_n", void 0);
__decorate([
    IsInt(),
    Min(5),
    Max(300),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "max_pump_duration_sec", void 0);
__decorate([
    IsInt(),
    Min(0),
    Max(60),
    __metadata("design:type", Number)
], UpdateDeviceConfigDto.prototype, "pump_hold_sec", void 0);
//# sourceMappingURL=update-device-config.dto.js.map