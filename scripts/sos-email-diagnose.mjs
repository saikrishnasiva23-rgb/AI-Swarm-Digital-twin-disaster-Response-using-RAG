/**
 * SOS email (SMTP) diagnostic without starting the dev server. Sends NO email.
 *
 *   npm run sos:email-diagnose
 *
 * Reports .env presence, which SMTP_* settings are missing/invalid, then connects to the SMTP
 * server and logs in (nodemailer verify). Never prints the password or username.
 */
import { runSmtpDiagnostic } from '../src/api/sosEmailService.js';

const diag = await runSmtpDiagnostic();
console.log(JSON.stringify(diag, null, 2));
process.exitCode = diag.status === 'configured' && diag.connection?.success ? 0 : 1;
