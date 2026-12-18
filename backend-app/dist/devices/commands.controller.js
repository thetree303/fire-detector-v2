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
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CommandsService } from './commands.service.js';
import { IssueCommandDto } from './dto/issue-command.dto.js';
let CommandsController = class CommandsController {
    commandsService;
    constructor(commandsService) {
        this.commandsService = commandsService;
    }
    issueCommand(deviceId, user, dto) {
        return this.commandsService.issueCommand(deviceId, user.userId, dto);
    }
    getCommand(commandId) {
        return this.commandsService.getCommand(commandId);
    }
};
__decorate([
    Post('devices/:id/commands'),
    HttpCode(HttpStatus.ACCEPTED),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, IssueCommandDto]),
    __metadata("design:returntype", void 0)
], CommandsController.prototype, "issueCommand", null);
__decorate([
    Get('commands/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CommandsController.prototype, "getCommand", null);
CommandsController = __decorate([
    Controller('api'),
    __metadata("design:paramtypes", [CommandsService])
], CommandsController);
export { CommandsController };
//# sourceMappingURL=commands.controller.js.map