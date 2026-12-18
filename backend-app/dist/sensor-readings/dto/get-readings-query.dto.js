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
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';
export class GetReadingsQueryDto {
    limit;
    from;
    to;
}
__decorate([
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(1),
    Max(500),
    __metadata("design:type", Number)
], GetReadingsQueryDto.prototype, "limit", void 0);
__decorate([
    IsOptional(),
    IsDateString({}, { message: 'from must be a valid ISO-8601 timestamp' }),
    __metadata("design:type", String)
], GetReadingsQueryDto.prototype, "from", void 0);
__decorate([
    IsOptional(),
    IsDateString({}, { message: 'to must be a valid ISO-8601 timestamp' }),
    __metadata("design:type", String)
], GetReadingsQueryDto.prototype, "to", void 0);
//# sourceMappingURL=get-readings-query.dto.js.map