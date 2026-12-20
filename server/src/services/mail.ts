import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { appConfig, platformEnv } from '../config.js';

export interface ContactMailPayload {
  name: string;
  email: string;
  message: string;
  ip: string;
  to: string;
}

export interface ContactMailResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return platformEnv('SMTP_HOST') !== '';
}

function smtpPort(): number {
  const parsed = Number.parseInt(platformEnv('SMTP_PORT', '587'), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 587;
}

export async function sendContactMail(payload: ContactMailPayload): Promise<ContactMailResult> {
  const host = platformEnv('SMTP_HOST');
  if (host === '') {
    // Email delivery is optional; the contact form still succeeds and we log locally.
    console.log('[mail] SMTP not configured; contact message recorded in log.', {
      name: payload.name.slice(0, 100),
      email: payload.email.slice(0, 255),
      to: payload.to.slice(0, 255),
      ip: payload.ip,
    });
    return { sent: false, skipped: true };
  }

  const user = appConfig('SMTP_USER');
  const pass = appConfig('SMTP_PASS');
  const from = platformEnv('SMTP_FROM') || payload.to || user || 'no-reply@localhost';
  const secure = platformEnv('SMTP_SECURE', '0') === '1';

  const transporter: Transporter = nodemailer.createTransport({
    host,
    port: smtpPort(),
    secure,
    auth: user !== '' ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  try {
    await transporter.sendMail({
      from,
      to: payload.to,
      subject: 'New message',
      text: ` Message:${payload.message} Email:${payload.email} Name:${payload.name} IP:${payload.ip}`,
    });
    return { sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[mail] Failed to send contact email:', message);
    return { sent: false, error: message };
  } finally {
    transporter.close();
  }
}
