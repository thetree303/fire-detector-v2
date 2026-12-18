var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { IncidentStatus, IncidentType } from '../enums/incident.enum.js';
export class ListIncidentsQueryDto {
    status;
    incident_type;
    page;
    page_size;
}
__decorate([
    IsOptional(),
    IsEnum(IncidentStatus, { message: 'status must be OPEN or CLOSED' }),
    __metadata("design:type", String)
], ListIncidentsQueryDto.prototype, "status", void 0);
__decorate([
    IsOptional(),
    IsEnum(IncidentType, { message: 'incident_type must be FIRE or GAS_LEAK' }),
    __metadata("design:type", String)
], ListIncidentsQueryDto.prototype, "incident_type", void 0);
__decorate([
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], ListIncidentsQueryDto.prototype, "page", void 0);
__decorate([
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(1),
    Max(100),
    __metadata("design:type", Number)
], ListIncidentsQueryDto.prototype, "page_size", void 0);
//# sourceMappingURL=list-incidents-query.dto.js.map