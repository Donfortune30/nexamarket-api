import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  async record(userId: string | null, eventType: string, success: boolean): Promise<void> {
    try {
      await this.prisma.authAuditEvent.create({ data: { userId, eventType, success } });
    } catch (error) {
      // Audit storage failure must not expose credentials or interrupt authentication.
      this.logger.error('Unable to persist authentication audit event.');
    }
  }
}
