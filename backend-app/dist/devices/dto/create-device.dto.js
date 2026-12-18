var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsEnum, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { DeviceType } from '../enums/device-type.enum.js';
export class CreateDeviceDto {
    device_id;
    device_type;
    device_name;
    zone_code;
}
__decorate([
    IsString(),
    Matches(/^[a-zA-Z0-9_-]{2,50}$/, {
        message: 'device_id must be 2..50 chars (letters, digits, -, _)',
    }),
    __metadata("design:type", String)
], CreateDeviceDto.prototype, "device_id", void 0);
__decorate([
    IsEnum(DeviceType, { message: 'device_type must be CONTROLLER or CAMERA' }),
    __metadata("design:type", String)
], CreateDeviceDto.prototype, "device_type", void 0);
__decorate([
    IsString(),
    IsNotEmpty({ message: 'device_name is required' }),
    MaxLength(100),
    __metadata("design:type", String)
], CreateDeviceDto.prototype, "device_name", void 0);
__decorate([
    IsString(),
    IsNotEmpty({ message: 'zone_code is required' }),
    MaxLength(50),
    __metadata("design:type", String)
], CreateDeviceDto.prototype, "zone_code", void 0);
//# sourceMappingURL=create-device.dto.js.map