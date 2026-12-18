import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface.js';
import { CommandsService } from './commands.service.js';
import { IssueCommandDto } from './dto/issue-command.dto.js';

@Controller('api')
export class CommandsController {
  constructor(private readonly commandsService: CommandsService) {}

  @Post('devices/:id/commands')
  @HttpCode(HttpStatus.ACCEPTED)
  issueCommand(
    @Param('id') deviceId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: IssueCommandDto,
  ) {
    return this.commandsService.issueCommand(deviceId, user.userId, dto);
  }

  @Get('commands/:id')
  getCommand(@Param('id') commandId: string) {
    return this.commandsService.getCommand(commandId);
  }
}
