import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface.js';
import { CommandsService } from './commands.service.js';
import { IssueCommandDto } from './dto/issue-command.dto.js';
import { ListCommandsQueryDto } from './dto/list-commands-query.dto.js';

@Controller('api')
export class CommandsController {
  constructor(private readonly commandsService: CommandsService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('devices/:id/commands')
  @HttpCode(HttpStatus.ACCEPTED)
  issueCommand(
    @Param('id') deviceId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: IssueCommandDto,
  ) {
    return this.commandsService.issueCommand(deviceId, user.userId, dto);
  }

  @Get('commands')
  listCommands(@Query() query: ListCommandsQueryDto) {
    return this.commandsService.listCommands(query);
  }

  @Get('commands/:id')
  getCommand(@Param('id') commandId: string) {
    return this.commandsService.getCommand(commandId);
  }
}
