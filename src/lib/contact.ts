// Contact details and social links as HTML. Used by the footer and the Contact
// page at build time, and by src/scripts/contact.ts to redraw them in the
// browser when they're changed in the admin, so a change shows without a rebuild.
import type { Settings } from './content';
import { iconSvg } from './icons';
import { esc } from './render';

type Contact = Pick<Settings, 'email' | 'phone' | 'whatsapp' | 'whatsappName' | 'location' | 'socials'>;

export const waLink = (whatsapp: string, text: string) =>
  whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}` : '';

const telLink = (phone: string) => `tel:${phone.replace(/\s/g, '')}`;

/** Footer: the round social icons under the logo. */
export const socialIconsHTML = (c: Contact) =>
  c.socials
    .map(
      (s) =>
        `<li><a href="${esc(s.url)}" rel="me noopener" target="_blank" aria-label="${esc(`${s.label}: ${s.handle}`)}">${iconSvg(s.icon, 18)}</a></li>`,
    )
    .join('');

/** Footer: the Follow column's list. */
export const socialListHTML = (c: Contact) =>
  c.socials
    .map(
      (s) =>
        `<li><a href="${esc(s.url)}" rel="me noopener" target="_blank" aria-label="${esc(`${s.label}: ${s.handle}`)}">${esc(s.label)} ${esc(s.handle)}</a></li>`,
    )
    .join('');

/** Footer: the Contact column's list. */
export const footerContactHTML = (c: Contact, hello: string) =>
  [
    c.email && `<li><a href="mailto:${esc(c.email)}">${iconSvg('mail', 18)} ${esc(c.email)}</a></li>`,
    c.phone && `<li><a href="${esc(telLink(c.phone))}">${iconSvg('phone', 18)} ${esc(c.phone)}</a></li>`,
    c.whatsapp && `<li><a href="${esc(waLink(c.whatsapp, hello))}">${iconSvg('whatsapp', 18)} WhatsApp</a></li>`,
    `<li class="muted">${iconSvg('pin', 18)} ${esc(c.location)}</li>`,
  ]
    .filter(Boolean)
    .join('');

/** Contact page: the "Other ways to reach me" list. */
export const contactWaysHTML = (c: Contact, hello: string) =>
  [
    c.email && `<li><a href="mailto:${esc(c.email)}">${iconSvg('mail')} ${esc(c.email)}</a></li>`,
    c.phone && `<li><a href="${esc(telLink(c.phone))}">${iconSvg('phone')} ${esc(c.phone)}</a></li>`,
    c.whatsapp &&
      `<li><a href="${esc(waLink(c.whatsapp, hello))}" target="_blank" rel="noopener" aria-label="${esc(`WhatsApp: ${c.whatsappName}`)}">${iconSvg('whatsapp')} WhatsApp · ${esc(c.whatsappName)}</a></li>`,
    `<li class="muted">${iconSvg('pin')} ${esc(c.location)}</li>`,
    ...c.socials.map(
      (s) =>
        `<li><a href="${esc(s.url)}" target="_blank" rel="me noopener" aria-label="${esc(`${s.label}: ${s.handle}`)}">${iconSvg(s.icon)} ${esc(s.label)} · ${esc(s.handle)}</a></li>`,
    ),
  ]
    .filter(Boolean)
    .join('');
