/**
 * Vite Dev Server & Middleware Plugin for Puducherry Disaster Response Backend API.
 * Provides working endpoints:
 * - POST /api/chat
 * - GET  /api/emergency-contacts
 * - GET  /api/health
 * - GET  /api/sos/email/status      (SMTP configuration check, no network)
 * - GET  /api/sos/email/diagnostic  (SMTP connect + login, sends nothing)
 * - POST /api/sos/email/send        (one SOS email, requires confirmed: true)
 */
import fs from 'node:fs';
import path from 'node:path';
import { disasterChatBackend } from './disasterChatBackend.js';
import { PUDUCHERRY_EMERGENCY_CONTACTS } from '../config/emergencyContacts.js';
import { getSmtpHealth, runSmtpDiagnostic, sendSosEmail } from './sosEmailService.js';

function sendJson(res, statusCode, body) {
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = statusCode;
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 10000) reject(new Error('Request body too large.'));
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function loadFacilitiesForBackend() {
  try {
    const geoPath = path.resolve('public/geographic_data/emergency_facilities.geojson');
    if (fs.existsSync(geoPath)) {
      const data = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
      const list = [];
      for (const f of data.features || []) {
        const p = { ...(f.properties || {}) };
        const lon = Number(p.longitude ?? f.geometry?.coordinates?.[0]);
        const lat = Number(p.latitude ?? f.geometry?.coordinates?.[1]);
        if (p.name && Number.isFinite(lon) && Number.isFinite(lat)) {
          p.longitude = lon;
          p.latitude = lat;
          list.push(p);
        }
      }
      disasterChatBackend.setFacilities(list);
      console.info(`[Backend] Pre-loaded ${list.length} emergency facilities for spatial lookup.`);
    }
  } catch (err) {
    console.warn('[Backend] Could not pre-load facilities:', err.message);
  }
}

export function disasterApiPlugin() {
  loadFacilitiesForBackend();
  return {
    name: 'disaster-api-plugin',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ? req.url.split('?')[0] : '';

        // 1. Health check endpoint
        if (url === '/api/health') {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({
            status: 'ok',
            service: 'Puducherry Disaster Decision Support API',
            totalDocumentsIndexed: disasterChatBackend.vectorStore.totalDocs,
            timestamp: new Date().toISOString(),
          }));
          return;
        }

        // 2. Emergency contacts endpoint
        if (url === '/api/emergency-contacts') {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({
            contacts: PUDUCHERRY_EMERGENCY_CONTACTS,
          }));
          return;
        }

        // 3. SOS Email: SMTP configuration status (no network access, no secrets)
        if (url === '/api/sos/email/status') {
          sendJson(res, 200, getSmtpHealth());
          return;
        }

        // 4. SOS Email: SMTP diagnostic (connect + TLS + login; never sends an email)
        if (url === '/api/sos/email/diagnostic') {
          try {
            sendJson(res, 200, await runSmtpDiagnostic());
          } catch (err) {
            sendJson(res, 500, { error: 'SMTP diagnostic failed unexpectedly.', details: err.message });
          }
          return;
        }

        // 5. SOS Email: send ONE email to ONE recipient after explicit confirmation
        if (url === '/api/sos/email/send') {
          if (req.method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
            return;
          }
          try {
            const payload = await readJsonBody(req);
            const result = await sendSosEmail({
              recipient: payload.recipient,
              disasterType: payload.disasterType,
              kind: payload.kind || 'alert',
              confirmed: payload.confirmed === true,
              location: payload.location || null,
            });
            sendJson(res, result.httpStatus || 200, result);
          } catch (err) {
            console.error('[API Error /api/sos/email/send]', err.message);
            sendJson(res, 400, { success: false, requestStatus: 'not_sent', error: err.message });
          }
          return;
        }

        // 6. Disaster Chat endpoint
        if (url === '/api/chat') {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Method not allowed. Use POST.' }));
            return;
          }

          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}');
              const result = await disasterChatBackend.processQuery(payload);

              res.setHeader('Content-Type', 'application/json');
              if (result.error) {
                res.statusCode = result.status || 400;
                res.end(JSON.stringify(result));
              } else {
                res.statusCode = 200;
                res.end(JSON.stringify(result));
              }
            } catch (err) {
              console.error('[API Error /api/chat]', err);
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                error: 'Internal server error processing disaster response query.',
                details: err.message,
              }));
            }
          });
          return;
        }

        next();
      });
    },
  };
}
