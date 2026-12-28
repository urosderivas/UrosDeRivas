// Avisos a las familias: cómo se ven en el email y en la notificación del móvil.
// El texto se escribe como las noticias: párrafos separados por una línea en blanco,
// enlaces [texto](https://...) o [texto](/market), y {nombre} para saludar a cada uno.
import { emailLayout, escapeHtml, Mail, p, SITE_URL } from "./mail.ts";

export type NoticeKind = 'club' | 'offer';

export interface Notice {
  kind: NoticeKind;
  title: string;
  body: string;
  imageUrl?: string | null;
  linkUrl?: string | null;
  linkLabel?: string | null;
}

export interface NoticeRecipient {
  email: string;
  firstName?: string;
  /** Para el enlace de baja (sin él, p. ej. en la prueba, el enlace lleva a la web) */
  unsubscribeToken?: string;
}

export const NOTICE_LIMITS = { title: 120, body: 4000, linkLabel: 60 };

/** Comprueba lo que manda el panel y lo deja limpio; lanza un error en español si algo no vale. */
export function cleanNotice(raw: any): Notice {
  const kind = raw?.kind;
  if (kind !== 'club' && kind !== 'offer') throw new Error('Elige el tipo de aviso.');
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const body = typeof raw.body === 'string' ? raw.body.replace(/\r\n/g, '\n').trim() : '';
  if (!title) throw new Error('Escribe el título del aviso.');
  if (title.length > NOTICE_LIMITS.title) throw new Error(`El título no puede pasar de ${NOTICE_LIMITS.title} caracteres.`);
  if (!body) throw new Error('Escribe el texto del aviso.');
  if (body.length > NOTICE_LIMITS.body) throw new Error(`El texto no puede pasar de ${NOTICE_LIMITS.body} caracteres.`);
  const imageUrl = typeof raw.imageUrl === 'string' && raw.imageUrl.trim() ? raw.imageUrl.trim() : null;
  if (imageUrl && !/^https:\/\/\S+$/.test(imageUrl)) throw new Error('La imagen tiene que ser una dirección https://');
  const linkUrl = typeof raw.linkUrl === 'string' && raw.linkUrl.trim() ? raw.linkUrl.trim() : null;
  if (linkUrl && !/^(https:\/\/|\/)\S*$/.test(linkUrl)) throw new Error('El enlace tiene que empezar por https:// o por / (una página de la web).');
  const linkLabel = typeof raw.linkLabel === 'string' && raw.linkLabel.trim() ? raw.linkLabel.trim() : null;
  if (linkLabel && linkLabel.length > NOTICE_LIMITS.linkLabel) throw new Error(`El texto del botón no puede pasar de ${NOTICE_LIMITS.linkLabel} caracteres.`);
  return { kind, title, body, imageUrl, linkUrl, linkLabel };
}

/** Dirección completa: los enlaces /market se convierten en la web del club. */
export function absoluteUrl(url: string): string {
  return url.startsWith('/') ? SITE_URL.replace(/\/$/, '') + url : url;
}

const LINK_PATTERN = /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g;

/** Pone el nombre de cada uno donde se haya escrito {nombre}. */
export function personalize(text: string, firstName?: string): string {
  return text.replace(/\{\s*nombre\s*\}/gi, firstName?.trim() || 'familia');
}

/** Texto con enlaces a HTML de email (escapado). */
function inlineHtml(line: string): string {
  let out = '';
  let last = 0;
  for (const m of line.matchAll(LINK_PATTERN)) {
    const i = m.index ?? 0;
    out += escapeHtml(line.slice(last, i));
    const text = m[1] ?? m[3];
    const href = absoluteUrl(m[2] ?? m[3]);
    out += `<a href="${escapeHtml(href)}" style="color:#9a7b1c;font-weight:bold">${escapeHtml(text)}</a>`;
    last = i + m[0].length;
  }
  return out + escapeHtml(line.slice(last));
}

/** Texto sin formato: los enlaces quedan como "texto (dirección)", o solo "texto" sin las direcciones. */
export function plainText(text: string, withUrls = true): string {
  return text.replace(LINK_PATTERN, (_all, label, href, bare) =>
    bare ?? (withUrls ? `${label} (${absoluteUrl(href)})` : label));
}

const paragraphs = (text: string) => text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);

const KIND_LABEL: Record<NoticeKind, string> = { club: 'Aviso del club', offer: 'Oferta de un patrocinador' };

/** Página de la web para darse de baja de este tipo de avisos. */
export function unsubscribeUrl(kind: NoticeKind, token?: string): string {
  const base = SITE_URL.replace(/\/$/, '');
  return token ? `${base}/avisos/baja?t=${encodeURIComponent(token)}&tipo=${kind === 'club' ? 'club' : 'ofertas'}` : `${base}/`;
}

/** Email de un aviso para una persona. */
export function noticeMail(notice: Notice, to: NoticeRecipient): Mail {
  const body = personalize(notice.body, to.firstName);
  const unsubscribe = unsubscribeUrl(notice.kind, to.unsubscribeToken);
  const what = notice.kind === 'club' ? 'avisos del club' : 'ofertas de los patrocinadores';
  const link = notice.linkUrl ? absoluteUrl(notice.linkUrl) : null;
  const linkLabel = notice.linkLabel || 'Ver más';

  const html = emailLayout({
    preheader: plainText(paragraphs(body)[0] || notice.title).slice(0, 140),
    title: notice.title,
    body: [
      notice.kind === 'offer'
        ? `<div style="margin:0 0 14px;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#9a7b1c">${KIND_LABEL.offer}</div>`
        : '',
      notice.imageUrl
        ? `<img src="${escapeHtml(notice.imageUrl)}" alt="" width="504" style="display:block;width:100%;max-width:504px;height:auto;border:0;border-radius:8px;margin:0 0 20px">`
        : '',
      ...paragraphs(body).map(par => p(par.split('\n').map(inlineHtml).join('<br>'))),
      link
        ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#0d0d0d;border-radius:8px">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 22px;color:#d4af37;font-size:15px;font-weight:bold;text-decoration:none">${escapeHtml(linkLabel)}</a>
</td></tr></table>`
        : '',
    ].join('\n'),
    footerExtra: `Te llega porque aceptaste recibir ${what} del club. ` +
      `<a href="${escapeHtml(unsubscribe)}" style="color:#9a7b1c">Darme de baja</a>`,
  });

  const text = [
    ...(notice.kind === 'offer' ? [KIND_LABEL.offer.toUpperCase(), ''] : []),
    notice.title,
    '',
    plainText(body),
    ...(link ? ['', `${linkLabel}: ${link}`] : []),
    '',
    'Club Uros de Rivas',
    '',
    `Te llega porque aceptaste recibir ${what} del club. Para darte de baja: ${unsubscribe}`,
  ].join('\n');

  return {
    mailbox: 'main',
    to: to.email,
    subject: notice.kind === 'offer' ? `${KIND_LABEL.offer}: ${notice.title}` : notice.title,
    text,
    html,
    unsubscribeUrl: to.unsubscribeToken ? unsubscribe : undefined,
  };
}

/** Lo que recibe el service worker de la web (public/sw.js) para enseñar la notificación. */
export function noticePushPayload(notice: Notice, firstName?: string): string {
  const text = plainText(paragraphs(personalize(notice.body, firstName)).join(' '), false).replace(/\s+/g, ' ');
  return JSON.stringify({
    title: notice.kind === 'offer' ? `Oferta · ${notice.title}` : notice.title,
    body: text.length > 180 ? text.slice(0, 177).trimEnd() + '…' : text,
    url: notice.linkUrl ? absoluteUrl(notice.linkUrl) : SITE_URL,
    image: notice.imageUrl || undefined,
  });
}
