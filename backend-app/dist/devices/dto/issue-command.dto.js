var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsEnum, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { CommandType } from '../enums/command.enum.js';
export class IssueCommandDto {
    command_type;
    duration_sec;
}
__decorate([
    IsEnum(CommandType, {
        message: 'command_type must be PUMP_ON, PUMP_OFF, or SILENCE_ALARM',
    }),
    __metadata("design:type", String)
], IssueCommandDto.prototype, "command_type", void 0);
__decorate([
    ValidateIf((o) => o.command_type === CommandType.PUMP_ON),
    IsInt({ message: 'duration_sec must be an integer between 1 and 60' }),
    Min(1, { message: 'duration_sec must be between 1 and 60' }),
    Max(60, { message: 'duration_sec must be between 1 and 60' }),
    __metadata("design:type", Number)
], IssueCommandDto.prototype, "duration_sec", void 0);
//# sourceMappingURL=issue-command.dto.js.map