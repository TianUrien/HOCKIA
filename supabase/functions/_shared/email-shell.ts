// NOTE: This file runs on Supabase Edge Functions (Deno runtime).
declare const Deno: { env: { get(key: string): string | undefined } }

import { escapeHtml } from './html-escape.ts'

/**
 * The frame new emails share, light and dark (design approved by the founder,
 * 2026-12-23). Used by the account emails; the emails that were already going
 * out keep their own markup until the founder approves moving them.
 *
 * Three kinds of mail app:
 *  - follows prefers-color-scheme: the styles below switch every colour and
 *    swap in the white logo;
 *  - ignores it and stays light: the inline colours are the light design;
 *  - darkens by itself: text and backgrounds are inverted by the app, and the
 *    ink logo has a thin white outline so it never disappears.
 * Colours are inline AND in bgcolor, so nothing depends on the <style> block.
 * All text is at least 4.5:1 in both (email-shell.test.ts).
 */

export const EMAIL_LIGHT = { bg: '#F6F4FA', card: '#FFFFFF', ink: '#0E0B1A', mut: '#5F5B6E', line: '#E6E3EE' } as const
export const EMAIL_DARK = { bg: '#0B0912', card: '#191624', ink: '#F7F5FC', mut: '#B3AEC4', line: '#2E293D' } as const
export const EMAIL_BUTTON = '#7C3AED'

const SITE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const L = EMAIL_LIGHT
const D = EMAIL_DARK

export function emailShell(input: { language: 'en' | 'es'; preview: string; inner: string; footer: string }): string {
  const logo = (file: string) => `src="${SITE_URL}/brand/email/${file}" alt="HOCKIA" width="140" height="32"`
  return `<!DOCTYPE html>
<html lang="${input.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    .bg { background: ${D.bg} !important; background-color: ${D.bg} !important; }
    .card { background: ${D.card} !important; background-color: ${D.card} !important; border-color: ${D.line} !important; }
    .ink { color: ${D.ink} !important; }
    .mut { color: ${D.mut} !important; }
    .line { border-color: ${D.line} !important; }
    .logo-light { display: none !important; }
    .logo-dark { display: block !important; max-height: none !important; }
  }
</style>
</head>
<body class="bg" bgcolor="${L.bg}" style="margin:0;padding:0;background:${L.bg};font-family:${FONT};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preview)}</div>
  <table role="presentation" class="bg" bgcolor="${L.bg}" width="100%" cellpadding="0" cellspacing="0" style="background:${L.bg};"><tr><td align="center" style="padding:28px 16px;">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;"><tr><td align="left">
      <img class="logo-light" ${logo('hockia-lockup-ink-outline-96h.png')} style="display:block;height:32px;width:140px;border:0;">
      <!--[if !mso]><!--><img class="logo-dark" ${logo('hockia-lockup-white-96h.png')} style="display:none;max-height:0;height:32px;width:140px;border:0;"><!--<![endif]-->
      ${input.inner}
      <p class="mut" style="margin:26px 0 0;text-align:center;font-size:13px;line-height:19px;color:${L.mut};">${escapeHtml(input.footer)}</p>
    </td></tr></table>
  </td></tr></table>
</body></html>`
}

/** The title is the news; one line under it. */
export const emailHeading = (title: string, lead: string) =>
  `<h1 class="ink" style="margin:28px 4px 0;font-size:28px;line-height:36px;font-weight:700;letter-spacing:-0.02em;color:${L.ink};">${escapeHtml(title)}</h1>
      <p class="mut" style="margin:8px 4px 0;font-size:16px;line-height:23px;color:${L.mut};">${escapeHtml(lead)}</p>`

/** A titled paragraph, for emailCard. */
export const emailSection = (title: string, body: string) =>
  `<p class="ink" style="margin:0;font-size:16px;line-height:22px;font-weight:700;color:${L.ink};">${escapeHtml(title)}</p>
        <p class="mut" style="margin:4px 0 0;font-size:16px;line-height:23px;color:${L.mut};">${escapeHtml(body)}</p>`

/** `rows` are HTML already escaped by the helpers above; a thin line goes between them. */
export const emailCard = (rows: string[]) =>
  `<table role="presentation" class="card" bgcolor="${L.card}" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;background:${L.card};border:1px solid ${L.line};border-radius:20px;border-collapse:separate;">${
    rows.map((row, i) => `<tr><td class="line" style="padding:16px 18px;${i > 0 ? `border-top:1px solid ${L.line};` : ''}">
        ${row}
      </td></tr>`).join('')
  }</table>`

/** One per email. The colour does not change in the dark. */
export const emailButton = (href: string, label: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;"><tr><td align="center" bgcolor="${EMAIL_BUTTON}" style="background:${EMAIL_BUTTON};border-radius:26px;">
        <a href="${escapeHtml(href)}" style="display:block;padding:15px 24px;font-size:17px;line-height:22px;font-weight:600;color:#FFFFFF;text-decoration:none;">${escapeHtml(label)}</a>
      </td></tr></table>`
