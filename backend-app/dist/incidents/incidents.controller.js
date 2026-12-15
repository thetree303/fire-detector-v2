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
import { IncidentsService } from './incidents.service.js';
let IncidentsController = class IncidentsController {
    incidentsService;
    constructor(incidentsService) {
        this.incidentsService = incidentsService;
    }
    list(status, incident_type, page, page_size) {
        return this.incidentsService.listIncidents({ status, incident_type, page, page_size });
    }
    getDetail(id) {
        return this.incidentsService.getIncidentDetail(id);
    }
};
__decorate([
    Get(),
    __param(0, Query('status')),
    __param(1, Query('incident_type')),
    __param(2, Query('page')),
    __param(3, Query('page_size')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String]),
    __metadata("design:returntype", void 0)
], IncidentsController.prototype, "list", null);
__decorate([
    Get(':id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], IncidentsController.prototype, "getDetail", null);
IncidentsController = __decorate([
    Controller('api/incidents'),
    __metadata("design:paramtypes", [IncidentsService])
], IncidentsController);
export { IncidentsController };
//# sourceMappingURL=incidents.controller.js.map