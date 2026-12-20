// Site-wide settings for thock&co.

export const siteConfig = {
  contact: {
    instagram: 'kaushrajesh',
    email: 'kaushrajesh04@gmail.com',
  },
  /**
   * Commission status, shown as two lamps. The inbox is always open; the bench
   * is "full" when you aren't taking builds and "open" when you are.
   */
  bench: 'full' as 'full' | 'open',
};

export const instagramUrl = `https://instagram.com/${siteConfig.contact.instagram}`;
export const emailUrl = `mailto:${siteConfig.contact.email}`;

export function emailDraftUrl(subject: string, body: string) {
  const params = new URLSearchParams({ subject, body });
  // URLSearchParams encodes spaces as "+", which mail apps show literally.
  return `${emailUrl}?${params.toString().replace(/\+/g, '%20')}`;
}
