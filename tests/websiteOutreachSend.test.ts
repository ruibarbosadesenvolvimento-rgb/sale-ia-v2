jest.mock('../src/modules/mercadoLivre/lib/prisma', () => ({
  prisma: {
    websiteProspect: { findUnique: jest.fn(), update: jest.fn() },
    websiteOutreach: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
    websiteOutreachEvent: { create: jest.fn() },
  },
}));

jest.mock('../src/services/prospecting/providers/emailProvider', () => ({
  emailManager: {
    registerProvider: jest.fn(),
    getStatus: jest.fn(),
    getActiveProvider: jest.fn(),
    send: jest.fn(),
  },
}));

jest.mock('../src/services/prospecting/providers/smtpEmailProvider', () => ({
  smtpEmailProvider: { name: 'mock-smtp' },
}));

import { prisma } from '../src/modules/mercadoLivre/lib/prisma';
import { emailManager } from '../src/services/prospecting/providers/emailProvider';
import { websiteOutreachService } from '../src/services/prospecting/websiteOutreachService';

const db = prisma as any;
const mail = emailManager as any;

describe('RB Factory outreach send idempotency', () => {
  const prospect = { id: 'prospect-1', email: 'owner@example.com' };
  const outreach = {
    id: 'outreach-1',
    prospectId: 'prospect-1',
    channel: 'EMAIL',
    status: 'READY',
    subject: 'Demo do site',
    body: 'Mensagem de apresentação',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    db.websiteProspect.findUnique.mockResolvedValue(prospect);
    db.websiteOutreach.findFirst.mockResolvedValue(outreach);
    db.websiteOutreach.updateMany.mockResolvedValue({ count: 1 });
    db.websiteOutreach.update.mockResolvedValue({ ...outreach, status: 'SENT' });
    db.websiteProspect.update.mockResolvedValue(prospect);
    mail.getStatus.mockReturnValue([{ name: 'mock-smtp', configured: true }]);
    mail.getActiveProvider.mockReturnValue({ name: 'mock-smtp' });
    mail.send.mockResolvedValue({ success: true, messageId: 'message-1' });
  });

  it('claims READY outreach before sending and marks it SENT', async () => {
    const result = await websiteOutreachService.sendOutreach('prospect-1');

    expect(db.websiteOutreach.updateMany).toHaveBeenCalledWith({
      where: { id: 'outreach-1', status: 'READY' },
      data: { status: 'SENDING' },
    });
    expect(mail.send).toHaveBeenCalledWith({
      to: 'owner@example.com',
      subject: 'Demo do site',
      body: 'Mensagem de apresentação',
    });
    expect(db.websiteOutreach.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'outreach-1' },
      data: expect.objectContaining({ status: 'SENT', messageId: 'message-1' }),
    }));
    expect(result.status).toBe('SENT');
  });

  it('does not send when another request already claimed the outreach', async () => {
    db.websiteOutreach.updateMany.mockResolvedValue({ count: 0 });
    db.websiteOutreach.findUnique.mockResolvedValue({ ...outreach, status: 'SENDING' });

    const result = await websiteOutreachService.sendOutreach('prospect-1');

    expect(result.status).toBe('SENDING');
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('does not resend an outreach already marked SENT', async () => {
    db.websiteOutreach.findFirst.mockResolvedValue({ ...outreach, status: 'SENT' });

    const result = await websiteOutreachService.sendOutreach('prospect-1');

    expect(result.status).toBe('ALREADY_SENT');
    expect(db.websiteOutreach.updateMany).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('leaves outreach READY when no email provider is configured', async () => {
    mail.getActiveProvider.mockReturnValue(null);

    const result = await websiteOutreachService.sendOutreach('prospect-1');

    expect(result.status).toBe('EMAIL_NOT_CONFIGURED');
    expect(db.websiteOutreach.updateMany).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('marks uncertain provider failures FAILED to prevent automatic duplicate delivery', async () => {
    mail.send.mockRejectedValue(new Error('provider timeout'));

    const result = await websiteOutreachService.sendOutreach('prospect-1');

    expect(result.status).toBe('FAILED');
    expect(result.error).toBe('OUTREACH_PROVIDER_ERROR');
    expect(db.websiteOutreach.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED', error: 'OUTREACH_PROVIDER_ERROR' }),
    }));
  });
});
