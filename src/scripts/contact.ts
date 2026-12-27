// Shows contact details and social links edited in the admin (Settings) before
// the next rebuild: the footer and the Contact page are redrawn from the
// current settings when they differ from the ones the page was built with.
import { contactWaysHTML, footerContactHTML, socialIconsHTML, socialListHTML } from '../lib/contact';
import { fetchSettings, type Settings } from '../lib/content';

const DRAW: Record<string, (s: Settings, hello: string) => string> = {
  'social-icons': socialIconsHTML,
  'social-list': socialListHTML,
  'footer-contact': footerContactHTML,
  'contact-ways': contactWaysHTML,
};

export async function liveContact() {
  const lists = document.querySelectorAll<HTMLElement>('[data-contact]');
  const form = document.querySelector<HTMLFormElement>('[data-form]');
  if (!lists.length && !form) return;
  const s = await fetchSettings();
  // The WhatsApp greeting is site text, which can also be edited in the admin.
  const edited = s.texts['brand.whatsappHello']?.trim();

  lists.forEach((el) => {
    const draw = DRAW[el.dataset.contact!];
    if (!draw) return;
    const html = draw(s, edited || el.dataset.hello || '');
    if (el.innerHTML !== html) el.innerHTML = html;
  });

  const hasSocials = s.socials.length > 0;
  document.querySelectorAll<HTMLElement>('[data-contact="social-icons"], [data-contact-col="socials"]').forEach((el) => {
    el.hidden = !hasSocials;
  });

  // The Contact page's form sends to the current email and WhatsApp number.
  if (form) {
    form.dataset.email = s.email;
    form.dataset.whatsapp = s.whatsapp;
    const wa = form.querySelector<HTMLElement>('button[value="whatsapp"]');
    const mail = form.querySelector<HTMLElement>('button[value="email"]');
    if (wa) wa.hidden = !s.whatsapp;
    if (mail) mail.hidden = !s.email;
    const any = Boolean(s.email || s.whatsapp);
    const actions = form.querySelector<HTMLElement>('[data-contact-actions]');
    const notice = form.querySelector<HTMLElement>('[data-contact-notice]');
    if (actions) actions.hidden = !any;
    if (notice) notice.hidden = any;
  }
}
