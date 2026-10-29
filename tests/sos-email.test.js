import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Never let tests reach a real SMTP server.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: mocks.createTransport } }));

import {
  SOS_DISASTER_TYPES,
  getSosTemplate,
} from '../src/config/sosAlertTemplates.js';
import {
  SMTP_KEYS,
  buildSosEmail,
  buildTransportOptions,
  classifySmtpError,
  getSmtpHealth,
  loadEnvConfiguration,
  normalizeEmailAddress,
  parseEnvText,
  runSmtpDiagnostic,
  sendSosEmail,
  _resetSendCooldownForTests,
} from '../src/api/sosEmailService.js';

const SECRET_PASSWORD = 'pw-not-a-real-secret-123';
const VALID_SMTP = {
  SMTP_HOST: 'smtp.testmail.dev',
  SMTP_PORT: '587',
  SMTP_USERNAME: 'alerts@testmail.dev',
  SMTP_PASSWORD: SECRET_PASSWORD,
  SMTP_FROM_EMAIL: 'AI Swarm <alerts@testmail.dev>',
  SMTP_USE_TLS: 'true',
};
const RECIPIENT = 'responder@example.org';

describe('SOS email (SMTP) feature', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    for (const k of SMTP_KEYS) delete process.env[k];
    mocks.verify.mockReset();
    mocks.sendMail.mockReset();
    mocks.createTransport.mockReset().mockImplementation(() => ({ verify: mocks.verify, sendMail: mocks.sendMail, close: () => {} }));
    _resetSendCooldownForTests();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('keeps the flood alert/safety texts and adds a TEST template per simulation scenario', () => {
    expect(Object.keys(SOS_DISASTER_TYPES).sort()).toEqual(['cyclone', 'earthquake', 'flood', 'heatwave', 'tsunami']);
    const flood = getSosTemplate('FLOOD');
    expect(flood.alertText).toContain('AI SWARM FLOOD ALERT — TEST');
    expect(flood.alertText).toContain('This is a test message, not a verified real-world emergency.');
    expect(flood.safetyText).toContain('AI SWARM FLOOD SAFETY — TEST');
    for (const t of Object.values(SOS_DISASTER_TYPES)) {
      expect(t.alertText).toMatch(/— TEST:/);
      expect(t.safetyText).toMatch(/— TEST:/);
    }
    expect(getSosTemplate('volcano')).toBeNull();
  });

  it('accepts exactly one valid recipient address and rejects lists or header injection', () => {
    expect(normalizeEmailAddress(' responder@example.org ')).toBe('responder@example.org');
    expect(normalizeEmailAddress('first.last+sos@mail.co.in')).toBe('first.last+sos@mail.co.in');
    expect(normalizeEmailAddress('a@b.com, c@d.com')).toBe('');
    expect(normalizeEmailAddress('a@b.com\r\nBcc: x@y.com')).toBe('');
    expect(normalizeEmailAddress('Name <a@b.com>')).toBe('');
    expect(normalizeEmailAddress('not-an-email')).toBe('');
    expect(normalizeEmailAddress('user@localhost')).toBe('');
    expect(normalizeEmailAddress(null)).toBe('');
  });

  it('lists exactly which SMTP settings are missing', () => {
    const health = getSmtpHealth();
    expect(health.status).toBe('missing_configuration');
    expect(health.isConfigured).toBe(false);
    expect(health.missing).toEqual(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_FROM_EMAIL']);
    expect(health.variables.SMTP_USE_TLS.defaulted).toBe(true);

    process.env.SMTP_HOST = 'smtp.testmail.dev';
    process.env.SMTP_PASSWORD = SECRET_PASSWORD;
    expect(getSmtpHealth().missing).toEqual(['SMTP_PORT', 'SMTP_USERNAME', 'SMTP_FROM_EMAIL']);
  });

  it('reports invalid SMTP settings with the reason', () => {
    Object.assign(process.env, VALID_SMTP, { SMTP_HOST: 'smtp://smtp.gmail.com', SMTP_PORT: 'abc', SMTP_FROM_EMAIL: 'nope', SMTP_USE_TLS: 'maybe' });
    const health = getSmtpHealth();
    expect(health.status).toBe('invalid_configuration');
    expect(health.invalid.map((i) => i.key).sort()).toEqual(['SMTP_FROM_EMAIL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USE_TLS']);
  });

  it('maps SMTP_USE_TLS and port to implicit TLS, STARTTLS, or no TLS', () => {
    const base = { host: 'smtp.testmail.dev', username: 'u', password: 'p' };
    expect(buildTransportOptions({ ...base, port: 465, useTls: true })).toMatchObject({ secure: true, requireTLS: false });
    expect(buildTransportOptions({ ...base, port: 587, useTls: true })).toMatchObject({ secure: false, requireTLS: true });
    expect(buildTransportOptions({ ...base, port: 25, useTls: false })).toMatchObject({ secure: false, requireTLS: false });
    expect(buildTransportOptions({ ...base, port: 587, useTls: true }).auth).toEqual({ user: 'u', pass: 'p' });
  });

  it('refuses to send without explicit confirmation, a valid recipient, or a supported disaster', async () => {
    Object.assign(process.env, VALID_SMTP);
    expect((await sendSosEmail({ recipient: RECIPIENT, confirmed: false })).httpStatus).toBe(400);
    expect((await sendSosEmail({ recipient: RECIPIENT, confirmed: 'yes' })).httpStatus).toBe(400);
    expect((await sendSosEmail({ recipient: 'bad', confirmed: true })).mode).toBe('INVALID_RECIPIENT');
    expect((await sendSosEmail({ recipient: RECIPIENT, disasterType: 'volcano', confirmed: true })).mode).toBe('INVALID_DISASTER_TYPE');
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it('returns not_sent (never success) and the missing fields when SMTP is not configured', async () => {
    const result = await sendSosEmail({ recipient: RECIPIENT, disasterType: 'flood', confirmed: true });
    expect(result.success).toBe(false);
    expect(result.httpStatus).toBe(503);
    expect(result.requestStatus).toBe('not_sent');
    expect(result.missing).toContain('SMTP_PASSWORD');
    expect(result.summary).toMatchObject({ configuration: 'missing_configuration', requestStatus: 'not_sent', messageId: null });
    expect(mocks.createTransport).not.toHaveBeenCalled();
  });

  it('sends ONE email with disaster type, alert details and safety instructions, reported as accepted (not delivered)', async () => {
    Object.assign(process.env, VALID_SMTP);
    mocks.sendMail.mockResolvedValue({ messageId: '<abc123@testmail.dev>', accepted: [RECIPIENT], rejected: [], response: '250 2.0.0 OK queued' });

    const result = await sendSosEmail({ recipient: RECIPIENT, disasterType: 'cyclone', confirmed: true, location: { lon: 79.83, lat: 11.93 } });

    expect(mocks.sendMail).toHaveBeenCalledTimes(1);
    const mail = mocks.sendMail.mock.calls[0][0];
    expect(mail.to).toBe(RECIPIENT);
    expect(mail.from).toBe(VALID_SMTP.SMTP_FROM_EMAIL);
    expect(mail.subject).toContain('TEST ONLY');
    expect(mail.subject).toContain('Cyclone');
    expect(mail.text).toContain('NOT A VERIFIED REAL-WORLD EMERGENCY');
    expect(mail.text).toContain('Disaster type: Cyclone (Simulated)');
    expect(mail.text).toContain(SOS_DISASTER_TYPES.cyclone.alertText);
    expect(mail.text).toContain(SOS_DISASTER_TYPES.cyclone.safetyText);
    expect(mail.text).toContain('11.93000° N, 79.83000° E');

    expect(result.success).toBe(true);
    expect(result.requestStatus).toBe('accepted_by_smtp');
    expect(result.messageId).toBe('<abc123@testmail.dev>');
    expect(result.summary.delivery).toContain('does not confirm');
    expect(JSON.stringify(result)).not.toContain(SECRET_PASSWORD);
  });

  it('reports a recipient refused by the server as rejected', async () => {
    Object.assign(process.env, VALID_SMTP);
    mocks.sendMail.mockResolvedValue({ messageId: '<x@y>', accepted: [], rejected: [RECIPIENT], response: '550 5.1.1 User unknown' });
    const result = await sendSosEmail({ recipient: RECIPIENT, confirmed: true });
    expect(result.success).toBe(false);
    expect(result.requestStatus).toBe('rejected');
  });

  it('reports an authentication failure with the real SMTP code and the fix', async () => {
    Object.assign(process.env, VALID_SMTP);
    mocks.sendMail.mockRejectedValue(Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted'), { code: 'EAUTH', responseCode: 535, response: '535-5.7.8 Username and Password not accepted' }));
    const result = await sendSosEmail({ recipient: RECIPIENT, confirmed: true });
    expect(result.success).toBe(false);
    expect(result.requestStatus).toBe('failed');
    expect(result.summary.errorCategory).toBe('invalid_credentials');
    expect(result.summary.errorCode).toBe(535);
    expect(result.summary.correctiveAction).toContain('app password');
    expect(JSON.stringify(result)).not.toContain(SECRET_PASSWORD);
  });

  it('blocks an immediate second send so a double click cannot send twice', async () => {
    Object.assign(process.env, VALID_SMTP);
    mocks.sendMail.mockResolvedValue({ messageId: '<1@x>', accepted: [RECIPIENT], rejected: [], response: '250 OK' });
    await sendSosEmail({ recipient: RECIPIENT, confirmed: true });
    const second = await sendSosEmail({ recipient: RECIPIENT, confirmed: true });
    expect(second.httpStatus).toBe(429);
    expect(mocks.sendMail).toHaveBeenCalledTimes(1);
  });

  it('diagnostic connects and logs in without sending, and reports login/connection failures', async () => {
    const notConfigured = await runSmtpDiagnostic();
    expect(notConfigured.connection.attempted).toBe(false);
    expect(mocks.createTransport).not.toHaveBeenCalled();

    Object.assign(process.env, VALID_SMTP);
    mocks.verify.mockResolvedValue(true);
    const ok = await runSmtpDiagnostic();
    expect(ok.status).toBe('configured');
    expect(ok.connection.success).toBe(true);

    mocks.verify.mockRejectedValue(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }));
    expect((await runSmtpDiagnostic()).status).toBe('authentication_failed');

    mocks.verify.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 1.2.3.4:587'), { code: 'ECONNECTION' }));
    const down = await runSmtpDiagnostic();
    expect(down.status).toBe('connection_failed');
    expect(down.connection.errorCategory).toBe('network_error');

    expect(mocks.sendMail).not.toHaveBeenCalled();
    expect(JSON.stringify(ok)).not.toContain(SECRET_PASSWORD);
  });

  it('classifies SMTP errors into distinct categories', () => {
    expect(classifySmtpError({ code: 'EAUTH', responseCode: 535 }).category).toBe('invalid_credentials');
    expect(classifySmtpError({ code: 'EDNS', message: 'getaddrinfo ENOTFOUND smtp.gmial.com' }).category).toBe('invalid_host');
    expect(classifySmtpError({ code: 'ESOCKET', message: 'wrong version number' }).category).toBe('tls_error');
    expect(classifySmtpError({ code: 'ETIMEDOUT', message: 'Connection timeout' }).category).toBe('network_error');
    expect(classifySmtpError({ code: 'EENVELOPE', responseCode: 553, message: 'Sender address rejected' }).category).toBe('rejected');
    expect(classifySmtpError({ responseCode: 451, message: 'Try again later' }).category).toBe('temporary_failure');
  });

  it('builds a verification email that is clearly labelled as a test', () => {
    const email = buildSosEmail({ disasterType: 'flood', kind: 'verification' });
    expect(email.subject).toContain('[TEST ONLY]');
    expect(email.text).toContain('This is not a real emergency.');
  });

  it('parses .env text and never loads the real .env file under Vitest', () => {
    const parsed = parseEnvText('export SMTP_HOST=smtp.gmail.com\r\nSMTP_PASSWORD="abcd efgh ijkl mnop"\r\nSMTP_PORT=587  # starttls\r\nSMTP_USE_TLS=\r\n');
    expect(parsed.SMTP_HOST).toBe('smtp.gmail.com');
    expect(parsed.SMTP_PASSWORD).toBe('abcd efgh ijkl mnop');
    expect(parsed.SMTP_PORT).toBe('587');
    expect(parsed.SMTP_USE_TLS).toBe('');
    expect(loadEnvConfiguration().filesLoaded).toHaveLength(0);
  });
});
