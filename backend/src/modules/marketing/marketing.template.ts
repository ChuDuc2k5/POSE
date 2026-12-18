export type MarketingProperty = {
  id: string;
  code: string;
  name: string;
  location: string;
  price: number | null;
  area: number | null;
  bedrooms: number | null;
  property_type: string;
  transaction_type: string | null;
  pick_reason?: string | null;
};
export type MarketingItem = {
  id: string;
  kind: 'Instant' | 'Digest';
  reason: 'New' | 'PriceDrop' | 'Digest';
  email: string;
  name: string | null;
  unsubscribe_token: string;
  summary: string | null;
  properties: MarketingProperty[];
};

const typeNames: Record<string, string> = {
  Apartment: 'Căn hộ',
  House: 'Nhà phố',
  Land: 'Đất nền',
  Villa: 'Biệt thự',
  Office: 'Văn phòng',
  Shop: 'Shophouse',
};

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

export function formatPrice(price: number | null, transaction: string | null) {
  if (price == null || !Number.isFinite(Number(price))) return 'Giá liên hệ';
  const value = Number(price);
  const format = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  const text =
    value >= 1e9 ? `${format(value / 1e9)} tỷ` : value >= 1e6 ? `${format(value / 1e6)} triệu` : `${format(value)} đ`;
  return transaction === 'Rent' ? `${text}/tháng` : text;
}

function facts(p: MarketingProperty) {
  return [
    typeNames[p.property_type] || p.property_type,
    p.area ? `${Number(p.area).toLocaleString('vi-VN')} m²` : null,
    p.bedrooms ? `${p.bedrooms} phòng ngủ` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function buildMarketingEmail(item: MarketingItem, baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, '');
  const first = item.properties[0];
  const subject =
    item.reason === 'New'
      ? `Căn mới phù hợp với bạn: ${first.name}`
      : item.reason === 'PriceDrop'
        ? `Giảm giá: ${first.name} giờ còn ${formatPrice(first.price, first.transaction_type)}`
        : `${item.properties.length} gợi ý bất động sản dành cho bạn tuần này`;
  const intro =
    item.reason === 'New'
      ? 'Một căn vừa mở bán khớp với nhu cầu bạn đã quan tâm gần đây.'
      : item.reason === 'PriceDrop'
        ? 'Một căn khớp với nhu cầu của bạn vừa được điều chỉnh giá.'
        : 'Đây là các căn đang mở bán khớp với nhu cầu bạn đã quan tâm gần đây.';
  const greeting = `Xin chào ${item.name?.trim() || 'bạn'},`;
  const unsubscribeUrl = `${base}/unsubscribe?token=${encodeURIComponent(item.unsubscribe_token)}`;
  const oneClickUrl = `${base}/api/marketing/unsubscribe?token=${encodeURIComponent(item.unsubscribe_token)}`;
  const link = (p: MarketingProperty) => `${base}/properties/${encodeURIComponent(p.id)}`;

  const cards = item.properties
    .map(
      (p) => `
      <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb">
        <a href="${escapeHtml(link(p))}" style="color:#0f2a4a;font-size:16px;font-weight:600;text-decoration:none">${escapeHtml(p.name)}</a>
        <div style="color:#6b7280;font-size:13px;margin-top:4px">${escapeHtml(p.location)}</div>
        <div style="color:#374151;font-size:13px;margin-top:4px">${escapeHtml(facts(p))}</div>
        <div style="color:#b45309;font-size:15px;font-weight:600;margin-top:6px">${escapeHtml(formatPrice(p.price, p.transaction_type))}</div>
        ${p.pick_reason ? `<div style="color:#0f766e;font-size:13px;margin-top:6px">Vì sao gợi ý: ${escapeHtml(p.pick_reason)}</div>` : ''}
      </td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html lang="vi"><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:24px">
      <tr><td style="font-size:20px;font-weight:700;color:#0f2a4a">TERAVA</td></tr>
      <tr><td style="padding-top:16px;color:#111827;font-size:14px">${escapeHtml(greeting)}</td></tr>
      <tr><td style="padding-top:8px;color:#374151;font-size:14px">${escapeHtml(intro)}</td></tr>
      ${item.summary ? `<tr><td style="padding-top:8px;color:#6b7280;font-size:13px;font-style:italic">Nhu cầu ghi nhận: ${escapeHtml(item.summary)}</td></tr>` : ''}
      ${cards}
      <tr><td style="padding-top:20px;color:#9ca3af;font-size:12px">
        Bạn nhận email này vì đã bật “Nhận email gợi ý bất động sản” trong Cài đặt quyền riêng tư.
        <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280">Hủy nhận email</a>.
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = [
    greeting,
    intro,
    item.summary ? `Nhu cầu ghi nhận: ${item.summary}` : '',
    '',
    ...item.properties.map(
      (p) =>
        `- ${p.name} (${p.location})\n  ${facts(p)} · ${formatPrice(p.price, p.transaction_type)}` +
        (p.pick_reason ? `\n  Vì sao gợi ý: ${p.pick_reason}` : '') +
        `\n  ${link(p)}`,
    ),
    '',
    `Hủy nhận email: ${unsubscribeUrl}`,
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
  return { subject, html, text, unsubscribeUrl, oneClickUrl };
}
