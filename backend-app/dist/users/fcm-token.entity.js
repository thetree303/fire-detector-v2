var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn, } from 'typeorm';
import { User } from './user.entity.js';
let FcmToken = class FcmToken {
    tokenId;
    userId;
    token;
    deviceLabel;
    isActive;
    updatedAt;
    user;
};
__decorate([
    PrimaryGeneratedColumn({ type: 'bigint', name: 'token_id' }),
    __metadata("design:type", String)
], FcmToken.prototype, "tokenId", void 0);
__decorate([
    Column({ type: 'bigint', name: 'user_id' }),
    __metadata("design:type", String)
], FcmToken.prototype, "userId", void 0);
__decorate([
    Column({ type: 'varchar', length: 512, unique: true }),
    __metadata("design:type", String)
], FcmToken.prototype, "token", void 0);
__decorate([
    Column({ type: 'varchar', length: 100, name: 'device_label', nullable: true }),
    __metadata("design:type", Object)
], FcmToken.prototype, "deviceLabel", void 0);
__decorate([
    Column({ type: 'boolean', name: 'is_active', default: true }),
    __metadata("design:type", Boolean)
], FcmToken.prototype, "isActive", void 0);
__decorate([
    UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' }),
    __metadata("design:type", Date)
], FcmToken.prototype, "updatedAt", void 0);
__decorate([
    ManyToOne(() => User, (user) => user.fcmTokens, { onDelete: 'CASCADE' }),
    JoinColumn({ name: 'user_id' }),
    __metadata("design:type", Object)
], FcmToken.prototype, "user", void 0);
FcmToken = __decorate([
    Entity({ name: 'fcm_tokens' })
], FcmToken);
export { FcmToken };
//# sourceMappingURL=fcm-token.entity.js.map