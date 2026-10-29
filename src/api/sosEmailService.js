/**
 * SOS Email Service — Puducherry Disaster Response AI Swarm Digital Twin.
 *
 * Sends the SOS test alert (disaster type, alert details, safety instructions) by SMTP using
 * nodemailer. Settings come only from backend environment variables (.env):
 *   SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, SMTP_USE_TLS
 *
 * Status vocabulary (never claims inbox delivery — SMTP cannot confirm that):
 *   not_sent          configuration missing/invalid, nothing contacted
 *   accepted_by_smtp  the SMTP server accepted the message for the recipient (250 OK)
 *   rejected          the SMTP server refused the sender or recipient
 *   failed            connection / TLS / authentication / other error
 *
 * The password is never returned, logged, or sent to the browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { getSosTemplate, SOS_VERIFICATION_EMAIL_TEXT } from '../config/sosAlertTemplates.js';

export const SMTP_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_FROM_EMAIL', 'SMTP_USE_TLS'];
const REQUIRED_SMTP_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_FROM_EMAIL'];

// Minimum gap between two real sends, so a double click cannot send the same alert twice.
const SEND_COOLDOWN_MS = 5000;
let lastSendAt = 0;

// ---------------------------------------------------------------------------
// .env loading (backend only)
// ---------------------------------------------------------------------------

// SMTP values set in the real OS/shell environment before Vite copied .env into process.env
// (this module is evaluated before vite.config's loadEnv runs). Used to detect conflicts and to
// clear values that were removed from .env without restarting the server.
const OS_SMTP_ENV = Object.fromEntries(SMTP_KEYS.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));

let lastEnvLoad = { filesLoaded: [], warnings: [], keysFromFiles: [] };

/**
 * Absolute path of the project root (this file is <root>/src/api/sosEmailService.js).
 */
export function getProjectRootDir() {
  try {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../');
  } catch {
    return process.cwd();
  }
}

// Values copied from .env.example documentation are not real settings.
function isPlaceholderValue(val) {
  return /x{6,}|^your[_-]|^<.*>$|changeme|placeholder|^replace|example\.(com|org|net)\b/i.test(val);
}

/**
 * Decodes an env file read as raw bytes. Windows editors often save UTF-16 LE (PowerShell 5.1
 * `>` / Out-File) or UTF-8 with BOM (Notepad), which a plain utf8 read turns into keys that never match.
 */
function decodeEnvFile(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.slice(2).toString('utf16le'), encoding: 'utf16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.slice(2));
    swapped.swap16();
    return { text: swapped.toString('utf16le'), encoding: 'utf16be' };
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: buf.slice(3).toString('utf8'), encoding: 'utf8-bom' };
  return { text: buf.toString('utf8'), encoding: 'utf8' };
}

/**
 * Parses KEY=VALUE lines (supports `export KEY=...`, quotes, and trailing ` # comments`).
 */
export function parseEnvText(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    let trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('export ')) trimmed = trimmed.slice(7).trim();
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    const quoted = val.match(/^(['"])(.*)\1$/);
    if (quoted) {
      val = quoted[2];
    } else {
      val = val.replace(/\s+#.*$/, '').trim();
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) out[key] = val;
  }
  return out;
}

/**
 * Loads <projectRoot>/.env and .env.local into process.env. Re-read on every request so edits to
 * .env apply without restarting the dev server. Skipped under Vitest so `npm test` can never pick
 * up real SMTP credentials.
 */
export function loadEnvConfiguration() {
  if (process.env.VITEST) {
    lastEnvLoad = { filesLoaded: [], warnings: ['.env loading disabled under Vitest.'], keysFromFiles: [] };
    return lastEnvLoad;
  }

  const root = getProjectRootDir();
  const filesLoaded = [];
  const warnings = [];
  const keysFromFiles = new Set();

  for (const fullPath of [path.resolve(root, '.env'), path.resolve(root, '.env.local')]) {
    try {
      if (!fs.existsSync(fullPath)) continue;
      const { text, encoding } = decodeEnvFile(fs.readFileSync(fullPath));
      if (encoding !== 'utf8') warnings.push(`${fullPath} is saved as ${encoding}; it was decoded, but saving it as plain UTF-8 is recommended.`);
      const parsed = parseEnvText(text);
      for (const [key, val] of Object.entries(parsed)) {
        if (SMTP_KEYS.includes(key) && val && isPlaceholderValue(val)) {
          warnings.push(`${key} in ${fullPath} still contains a documentation placeholder; replace it with your real value.`);
        } else if (val) {
          process.env[key] = val;
          keysFromFiles.add(key);
        } else if (REQUIRED_SMTP_KEYS.includes(key)) {
          warnings.push(`${key} is present in ${fullPath} but its value is empty.`);
        }
      }
      filesLoaded.push({ path: fullPath, encoding, keys: Object.keys(parsed).filter((k) => parsed[k]) });
    } catch (err) {
      warnings.push(`Could not read ${fullPath}: ${err.message}`);
    }
  }

  // Common Windows pitfall: Notepad saves ".env" as ".env.txt" when extensions are hidden.
  for (const misnamed of ['.env.txt', 'env', '.env.env']) {
    if (fs.existsSync(path.resolve(root, misnamed))) {
      warnings.push(`Found "${misnamed}" in ${root}. It is NOT loaded; rename it to exactly ".env".`);
    }
  }

  for (const key of SMTP_KEYS) {
    if (keysFromFiles.has(key)) {
      if (OS_SMTP_ENV[key] && OS_SMTP_ENV[key] !== process.env[key]) {
        warnings.push(`${key} is also set in the Windows/shell environment with a different value; the .env value is used.`);
      }
    } else if (OS_SMTP_ENV[key]) {
      process.env[key] = OS_SMTP_ENV[key];
    } else {
      // Removed or emptied in .env: do not keep a stale value from an earlier load.
      delete process.env[key];
    }
  }

  lastEnvLoad = { filesLoaded, warnings, keysFromFiles: [...keysFromFiles] };
  return lastEnvLoad;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Returns the trimmed address if it is ONE valid email address, otherwise ''.
 * Rejects lists, display names and CR/LF so the recipient cannot inject extra recipients/headers.
 */
export function normalizeEmailAddress(value) {
  if (typeof value !== 'string') return '';
  const s = value.trim();
  if (!s || s.length > 254 || /[\r\n,;<>\s"]/.test(s)) return '';
  const at = s.lastIndexOf('@');
  if (at < 1) return '';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  if (local.length > 64 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return '';
  if (!/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(domain)) return '';
  return s;
}

/** Extracts the address from "Name <user@host>" or a bare address. */
function extractFromAddress(value) {
  const m = String(value || '').trim().match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/);
  return normalizeEmailAddress(m ? m[2] : String(value || '').trim());
}

function parseBool(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return null;
}

/**
 * Reads SMTP settings from process.env. The password is only returned for building the transport
 * and is never included in any response.
 */
function readSmtpEnv() {
  const host = (process.env.SMTP_HOST || '').trim();
  const portRaw = (process.env.SMTP_PORT || '').trim();
  const username = (process.env.SMTP_USERNAME || '').trim();
  // Passwords may legitimately contain spaces (Gmail app passwords are shown in groups of 4).
  const password = (process.env.SMTP_PASSWORD || '').replace(/^\s+|\s+$/g, '');
  const fromEmail = (process.env.SMTP_FROM_EMAIL || '').trim();
  const useTlsRaw = (process.env.SMTP_USE_TLS || '').trim();
  const port = /^\d+$/.test(portRaw) ? Number(portRaw) : NaN;
  const useTlsParsed = useTlsRaw ? parseBool(useTlsRaw) : true;
  return { host, portRaw, port, username, password, fromEmail, useTlsRaw, useTls: useTlsParsed };
}

/**
 * nodemailer transport options for the configured TLS mode:
 * - SMTP_USE_TLS=true + port 465 -> implicit TLS (SMTPS)
 * - SMTP_USE_TLS=true + other port (587) -> STARTTLS required
 * - SMTP_USE_TLS=false -> plain connection (STARTTLS only if the server offers it)
 */
export function buildTransportOptions(cfg) {
  const secure = Boolean(cfg.useTls) && cfg.port === 465;
  return {
    host: cfg.host,
    port: cfg.port,
    secure,
    requireTLS: Boolean(cfg.useTls) && !secure,
    auth: { user: cfg.username, pass: cfg.password },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  };
}

function describeTlsMode(cfg) {
  if (!cfg.useTls) return 'TLS off (plain SMTP; STARTTLS only if offered)';
  return cfg.port === 465 ? 'Implicit TLS (SMTPS, port 465)' : 'STARTTLS required';
}

/**
 * Configuration check without contacting the server. Reports exactly which fields are missing
 * or invalid; never returns the password or username.
 */
export function getSmtpHealth() {
  const envLoad = loadEnvConfiguration();
  const cfg = readSmtpEnv();
  const projectRoot = getProjectRootDir();
  const envPath = path.resolve(projectRoot, '.env');
  const envFileExists = fs.existsSync(envPath);

  const checks = {
    SMTP_HOST: { exists: Boolean(cfg.host), validFormat: /^[A-Za-z0-9.-]+$/.test(cfg.host) && cfg.host.includes('.') },
    SMTP_PORT: { exists: Boolean(cfg.portRaw), validFormat: Number.isInteger(cfg.port) && cfg.port >= 1 && cfg.port <= 65535 },
    SMTP_USERNAME: { exists: Boolean(cfg.username), validFormat: Boolean(cfg.username) },
    SMTP_PASSWORD: { exists: Boolean(cfg.password), validFormat: Boolean(cfg.password) },
    SMTP_FROM_EMAIL: { exists: Boolean(cfg.fromEmail), validFormat: Boolean(extractFromAddress(cfg.fromEmail)) },
    SMTP_USE_TLS: { exists: Boolean(cfg.useTlsRaw), validFormat: cfg.useTls !== null, defaulted: !cfg.useTlsRaw },
  };

  const missing = REQUIRED_SMTP_KEYS.filter((k) => !checks[k].exists);
  const invalid = [];
  if (checks.SMTP_HOST.exists && !checks.SMTP_HOST.validFormat) invalid.push({ key: 'SMTP_HOST', reason: 'Use only the server name, e.g. smtp.gmail.com (no "smtp://", port or spaces).' });
  if (checks.SMTP_PORT.exists && !checks.SMTP_PORT.validFormat) invalid.push({ key: 'SMTP_PORT', reason: 'Must be a number, usually 587 (STARTTLS) or 465 (SSL/TLS).' });
  if (checks.SMTP_FROM_EMAIL.exists && !checks.SMTP_FROM_EMAIL.validFormat) invalid.push({ key: 'SMTP_FROM_EMAIL', reason: 'Must be an email address, e.g. alerts@yourdomain.com or "AI Swarm <alerts@yourdomain.com>".' });
  if (!checks.SMTP_USE_TLS.validFormat) invalid.push({ key: 'SMTP_USE_TLS', reason: 'Must be true or false.' });
  if (cfg.useTls === false && cfg.port === 465) invalid.push({ key: 'SMTP_USE_TLS', reason: 'Port 465 always uses TLS; set SMTP_USE_TLS=true or use port 587.' });

  const base = {
    provider: 'smtp',
    variables: checks,
    settings: {
      host: cfg.host || null,
      port: Number.isInteger(cfg.port) ? cfg.port : null,
      fromEmail: cfg.fromEmail || null,
      useTls: cfg.useTls,
      tlsMode: cfg.useTls === null || !Number.isInteger(cfg.port) ? null : describeTlsMode(cfg),
      usernameConfigured: Boolean(cfg.username),
      passwordConfigured: Boolean(cfg.password),
    },
    missing,
    invalid,
    projectRoot,
    envPath,
    envFileExists,
    envWarnings: envLoad.warnings,
  };

  if (missing.length > 0) {
    return {
      ...base,
      status: 'missing_configuration',
      isConfigured: false,
      details: envFileExists
        ? `Missing SMTP setting(s): ${missing.join(', ')}. Add them with real values to ${envPath}.`
        : `Missing SMTP setting(s): ${missing.join(', ')}. The file ${envPath} does not exist (.env.example is only a template).`,
    };
  }
  if (invalid.length > 0) {
    return {
      ...base,
      status: 'invalid_configuration',
      isConfigured: false,
      details: `Invalid SMTP setting(s): ${invalid.map((i) => `${i.key} — ${i.reason}`).join(' ')}`,
    };
  }
  return {
    ...base,
    status: 'configured',
    isConfigured: true,
    details: `SMTP settings loaded: ${cfg.host}:${cfg.port}, ${describeTlsMode(cfg)}, from ${cfg.fromEmail}.`,
  };
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/**
 * Maps a nodemailer/SMTP error to a stable category, the real SMTP code/response, and a fix.
 * Categories: invalid_credentials, invalid_host, tls_error, network_error, rejected,
 * temporary_failure, smtp_error.
 */
export function classifySmtpError(err) {
  const code = err?.code || null;
  const responseCode = typeof err?.responseCode === 'number' ? err.responseCode : null;
  const msg = err?.message || '';
  const base = { code, responseCode, smtpResponse: err?.response || null, providerMessage: msg };
  const rc = responseCode ? ` (SMTP ${responseCode})` : '';

  if (code === 'EAUTH' || [530, 534, 535].includes(responseCode)) {
    return { ...base, category: 'invalid_credentials', message: `The SMTP server rejected the login${rc}.`, action: 'Check SMTP_USERNAME and SMTP_PASSWORD. Gmail, Outlook and Yahoo need an app password (2-Step Verification on), not your normal sign-in password.' };
  }
  if (code === 'EDNS' || /ENOTFOUND|EAI_AGAIN/.test(msg)) {
    return { ...base, category: 'invalid_host', message: `SMTP_HOST could not be resolved (${msg}).`, action: "Check SMTP_HOST is your provider's SMTP server name, e.g. smtp.gmail.com, and that this computer has internet access." };
  }
  if (code === 'ETLS' || /wrong version number|ssl3_get_record|certificate|self[- ]signed|tls/i.test(msg)) {
    return { ...base, category: 'tls_error', message: `TLS negotiation with the SMTP server failed (${msg}).`, action: 'Port 465 uses SSL/TLS from the start; port 587 uses STARTTLS. Use SMTP_PORT=587 with SMTP_USE_TLS=true, or SMTP_PORT=465 with SMTP_USE_TLS=true.' };
  }
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ECONNRESET'].includes(code) || /ECONNREFUSED|ETIMEDOUT|ECONNRESET|timeout/i.test(msg)) {
    return { ...base, category: 'network_error', message: `Could not connect to the SMTP server (${code || 'network error'}: ${msg}).`, action: 'Check SMTP_HOST and SMTP_PORT, the internet connection, and any firewall/antivirus or network that blocks outgoing ports 465/587.' };
  }
  if (code === 'EENVELOPE' || [550, 551, 552, 553, 554].includes(responseCode)) {
    return { ...base, category: 'rejected', message: `The SMTP server refused the sender or recipient${rc}: ${msg}`, action: 'SMTP_FROM_EMAIL must be an address your SMTP account may send from (usually the same as SMTP_USERNAME). Check the recipient address is correct.' };
  }
  if (responseCode >= 400 && responseCode < 500) {
    return { ...base, category: 'temporary_failure', message: `The SMTP server temporarily refused the message${rc}: ${msg}`, action: 'Wait a minute and try once more (rate limit or greylisting).' };
  }
  return { ...base, category: 'smtp_error', message: `SMTP error${rc}: ${msg || 'unknown error'}`, action: "Check the SMTP settings against your email provider's documentation." };
}

// ---------------------------------------------------------------------------
// Email content
// ---------------------------------------------------------------------------

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeLocation(location) {
  const lon = Number(location?.lon);
  const lat = Number(location?.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lon, lat };
}

/**
 * Builds the SOS email. kind 'alert' = disaster alert + safety instructions;
 * kind 'verification' = one-line delivery test.
 */
export function buildSosEmail({ disasterType = 'flood', kind = 'alert', location = null, generatedAt = new Date() } = {}) {
  const template = getSosTemplate(disasterType);
  if (!template) throw new Error(`Unsupported disaster type: ${disasterType}`);
  const loc = normalizeLocation(location);
  const generated = `${generatedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
  const banner = '*** SIMULATED TEST ALERT — NOT A VERIFIED REAL-WORLD EMERGENCY ***';
  const footer = [
    'In a real emergency in Puducherry call 112 (all emergencies), 108 (ambulance), 101 (fire) or 1077 (disaster helpline).',
    'This email was generated by the AI Swarm Digital Twin disaster-response simulation for testing. Do not act on it as a real alert.',
  ];

  if (kind === 'verification') {
    const subject = '[TEST ONLY] AI Swarm SOS email delivery verification';
    const text = [banner, '', SOS_VERIFICATION_EMAIL_TEXT, '', `Generated: ${generated}`, '', ...footer].join('\n');
    const html = `<p style="color:#b91c1c;font-weight:bold;">${escapeHtml(banner)}</p><p>${escapeHtml(SOS_VERIFICATION_EMAIL_TEXT)}</p><p style="color:#555;">Generated: ${escapeHtml(generated)}</p>${footer.map((f) => `<p style="color:#555;font-size:12px;">${escapeHtml(f)}</p>`).join('')}`;
    return { subject, text, html, template };
  }

  const subject = `[TEST ONLY – SIMULATED] AI Swarm ${template.label} Alert — Puducherry Digital Twin`;
  const meta = [
    `Disaster type: ${template.label} (Simulated)`,
    `Generated: ${generated}`,
    'Source: AI Swarm Digital Twin — Puducherry Disaster Response (TEST ONLY)',
    ...(loc ? [`Location (simulation marker): ${loc.lat.toFixed(5)}° N, ${loc.lon.toFixed(5)}° E`] : []),
  ];
  const text = [
    banner, '', ...meta, '',
    'ALERT DETAILS', template.alertText, '',
    'SAFETY INSTRUCTIONS', template.safetyText, '',
    ...footer,
  ].join('\n');
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:640px;">
      <p style="background:#fef3c7;border:1px solid #f59e0b;padding:8px;color:#92400e;font-weight:bold;">${escapeHtml(banner)}</p>
      <p>${meta.map(escapeHtml).join('<br>')}</p>
      <h3 style="color:#b91c1c;margin-bottom:4px;">Alert details</h3>
      <p>${escapeHtml(template.alertText)}</p>
      <h3 style="color:#b91c1c;margin-bottom:4px;">Safety instructions</h3>
      <p>${escapeHtml(template.safetyText)}</p>
      ${footer.map((f) => `<p style="color:#555;font-size:12px;">${escapeHtml(f)}</p>`).join('')}
    </div>`;
  return { subject, text, html, template };
}

// ---------------------------------------------------------------------------
// Result summary for the SOS modal
// ---------------------------------------------------------------------------

function buildResultSummary({ health, requestStatus, info = null, classification = null, details = null, action = null }) {
  return {
    provider: health?.settings?.host ? `SMTP (${health.settings.host}:${health.settings.port})` : 'SMTP',
    configuration: health?.status || null,
    requestStatus,
    messageId: info?.messageId || null,
    smtpResponse: info?.response || classification?.smtpResponse || null,
    accepted: info?.accepted || [],
    rejected: info?.rejected || [],
    delivery: requestStatus === 'accepted_by_smtp'
      ? 'Not tracked: SMTP acceptance does not confirm the recipient received it. Check the inbox and spam folder.'
      : null,
    errorCategory: classification?.category || null,
    errorCode: classification?.responseCode || classification?.code || null,
    errorDetails: classification?.message || details,
    correctiveAction: classification?.action || action,
  };
}

function notConfiguredAction(health) {
  const fields = [...health.missing, ...health.invalid.map((i) => i.key)];
  return `Set ${fields.join(', ')} in ${health.envPath} and save it (the backend re-reads .env on every request), then click "SMTP Diagnostic".`;
}

// ---------------------------------------------------------------------------
// Diagnostic (connects + authenticates, sends nothing)
// ---------------------------------------------------------------------------

export async function runSmtpDiagnostic() {
  const health = getSmtpHealth();
  if (!health.isConfigured) {
    return {
      ...health,
      connection: { attempted: false, success: false },
      diagnosticSummary: health.details,
      correctiveAction: notConfiguredAction(health),
    };
  }

  const cfg = readSmtpEnv();
  const transporter = nodemailer.createTransport(buildTransportOptions(cfg));
  try {
    // verify(): DNS + TCP connect + TLS + AUTH. No message is sent.
    await transporter.verify();
    return {
      ...health,
      connection: { attempted: true, success: true, tlsMode: describeTlsMode(cfg), authenticated: true },
      diagnosticSummary: `Connected to ${cfg.host}:${cfg.port} (${describeTlsMode(cfg)}) and logged in successfully. No email was sent.`,
    };
  } catch (err) {
    const c = classifySmtpError(err);
    return {
      ...health,
      status: c.category === 'invalid_credentials' ? 'authentication_failed' : 'connection_failed',
      isConfigured: false,
      connection: { attempted: true, success: false, errorCategory: c.category, errorCode: c.responseCode || c.code, smtpResponse: c.smtpResponse },
      diagnosticSummary: `${c.message} No email was sent.`,
      correctiveAction: c.action,
    };
  } finally {
    transporter.close?.();
  }
}

// ---------------------------------------------------------------------------
// Send (only after explicit confirmation)
// ---------------------------------------------------------------------------

/**
 * Sends exactly ONE SOS email to ONE recipient after explicit confirmation.
 * @param {{recipient:string, disasterType?:string, kind?:'alert'|'verification', confirmed:boolean, location?:{lon:number,lat:number}}} options
 */
export async function sendSosEmail({ recipient, disasterType = 'flood', kind = 'alert', confirmed = false, location = null } = {}) {
  if (confirmed !== true) {
    return { success: false, httpStatus: 400, mode: 'CONFIRMATION_REQUIRED', requestStatus: 'not_sent', error: 'Explicit confirmation is required before sending an SOS email.' };
  }

  const to = normalizeEmailAddress(recipient);
  if (!to) {
    return { success: false, httpStatus: 400, mode: 'INVALID_RECIPIENT', requestStatus: 'not_sent', error: 'Enter one valid recipient email address, e.g. name@example.com.' };
  }

  const template = getSosTemplate(disasterType);
  if (!template) {
    return { success: false, httpStatus: 400, mode: 'INVALID_DISASTER_TYPE', requestStatus: 'not_sent', error: `Unsupported disaster type "${disasterType}".` };
  }
  if (kind !== 'alert' && kind !== 'verification') {
    return { success: false, httpStatus: 400, mode: 'INVALID_KIND', requestStatus: 'not_sent', error: `Unsupported email kind "${kind}".` };
  }

  const health = getSmtpHealth();
  if (!health.isConfigured) {
    return {
      success: false,
      httpStatus: 503,
      mode: 'NOT_CONFIGURED',
      requestStatus: 'not_sent',
      status: health.status,
      recipient: to,
      disasterType: template.id,
      missing: health.missing,
      invalid: health.invalid,
      error: `SMTP NOT CONFIGURED (${health.status}): ${health.details}`,
      summary: buildResultSummary({ health, requestStatus: 'not_sent', details: health.details, action: notConfiguredAction(health) }),
    };
  }

  const now = Date.now();
  if (now - lastSendAt < SEND_COOLDOWN_MS) {
    return { success: false, httpStatus: 429, mode: 'COOLDOWN', requestStatus: 'not_sent', error: 'An SOS email was just sent. Wait a few seconds before sending another.' };
  }
  lastSendAt = now;

  const cfg = readSmtpEnv();
  const email = buildSosEmail({ disasterType: template.id, kind, location });
  const transporter = nodemailer.createTransport(buildTransportOptions(cfg));

  try {
    const info = await transporter.sendMail({
      from: cfg.fromEmail,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: { 'X-AI-Swarm-Test-Alert': 'true' },
    });

    const accepted = (info.accepted || []).map(String);
    const wasAccepted = accepted.some((a) => a.toLowerCase() === to.toLowerCase());
    const requestStatus = wasAccepted ? 'accepted_by_smtp' : 'rejected';
    return {
      success: wasAccepted,
      httpStatus: wasAccepted ? 200 : 502,
      mode: kind === 'verification' ? 'VERIFICATION_EMAIL' : 'SOS_EMAIL',
      requestStatus,
      recipient: to,
      disasterType: template.id,
      subject: email.subject,
      messageId: info.messageId || null,
      smtpResponse: info.response || null,
      summary: buildResultSummary({
        health,
        requestStatus,
        info,
        details: wasAccepted ? null : `The SMTP server did not accept ${to}.`,
        action: wasAccepted ? null : 'Check the recipient address and that SMTP_FROM_EMAIL may send to external addresses.',
      }),
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    const c = classifySmtpError(err);
    const requestStatus = c.category === 'rejected' ? 'rejected' : 'failed';
    return {
      success: false,
      // 502: the backend worked, but the SMTP server (or the network to it) refused the request.
      httpStatus: 502,
      mode: kind === 'verification' ? 'VERIFICATION_EMAIL' : 'SOS_EMAIL',
      requestStatus,
      status: c.category,
      recipient: to,
      disasterType: template.id,
      error: `${c.message} Fix: ${c.action}`,
      summary: buildResultSummary({ health, requestStatus, classification: c }),
      timestamp: new Date().toISOString(),
    };
  } finally {
    transporter.close?.();
  }
}

/** Test helper: resets the double-send cooldown. */
export function _resetSendCooldownForTests() {
  lastSendAt = 0;
}
