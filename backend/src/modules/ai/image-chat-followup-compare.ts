import { areaLabel } from './image-chat.logic.js';
import { priceLabel } from './money.js';
import { foldText } from './image-chat-followup-intent.js';
import { comparisonLine, money, type Home } from './image-chat-followup-parse.js';
import type { PhotoFollowUp } from './image-chat-followup.js';

export function perM2(home: Home) {
  if (home.price_vnd === null || !home.area_m2) return null;
  const step = home.transaction_type === 'Rent' ? 1000 : 100000;
  return Math.round(home.price_vnd / home.area_m2 / step) * step;
}

export function perM2Label(value: number, rent: boolean) {
  if (rent) return `${Math.round(value / 1000).toLocaleString('vi-VN')} nghìn đồng/m²/tháng`.replace(' nghìn', '.000');
  return `${(Math.round(value / 100000) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu đồng/m²`;
}

type NumericField = 'price_vnd' | 'area_m2' | 'bedrooms' | 'per_m2';

function numericValue(home: Home, field: NumericField) {
  if (field === 'per_m2') return perM2(home);
  return home[field];
}

function numericLabel(home: Home, field: NumericField, value: number) {
  if (field === 'price_vnd') return money(home);
  if (field === 'area_m2') return areaLabel(value);
  if (field === 'bedrooms') return `${value} phòng ngủ`;
  return `khoảng ${perM2Label(value, home.transaction_type === 'Rent')}`;
}

function missingNumeric(home: Home, field: NumericField) {
  const missing =
    field === 'price_vnd' || (field === 'per_m2' && home.price_vnd === null)
      ? 'giá'
      : field === 'area_m2' || field === 'per_m2'
        ? 'diện tích'
        : 'số phòng ngủ';
  return `Căn số ${home.image} chưa rõ ${missing} nên mình chưa so được.`;
}

function mixedTransactionReply(homes: Home[], field: NumericField) {
  if (field !== 'price_vnd' && field !== 'per_m2') return null;
  const known = homes.filter((home) => home.readable && numericValue(home, field) !== null);
  if (new Set(known.map((home) => home.transaction_type)).size < 2) return null;
  const sale = homes
    .filter((home) => home.readable && home.transaction_type === 'Sale')
    .map((home) => `căn số ${home.image}`);
  const rent = homes
    .filter((home) => home.readable && home.transaction_type === 'Rent')
    .map((home) => `căn số ${home.image}`);
  const group = (items: string[], label: string) => (items.length ? `${items.join(', ')} là tin ${label}` : '');
  const groups = [group(sale, 'bán'), group(rent, 'cho thuê')].filter(Boolean).join(', ');
  return `${groups.charAt(0).toUpperCase()}${groups.slice(1)} nên mình không so sánh giá được.`;
}

function numericComparison(homes: Home[], field: NumericField, high: boolean) {
  const mixed = mixedTransactionReply(homes, field);
  if (mixed) return mixed;
  const values = homes
    .filter((home) => home.readable)
    .map((home) => ({ home, value: numericValue(home, field) }))
    .filter((item): item is { home: Home; value: number } => item.value !== null);
  const missing = homes.filter((home) => home.readable && numericValue(home, field) === null);
  if (values.length < 2)
    return [
      ...missing.map((home) => missingNumeric(home, field)),
      ...values.map(({ home, value }) => `Căn số ${home.image}: ${numericLabel(home, field, value)}.`),
    ].join(' ');
  const winnerValue = high
    ? Math.max(...values.map((item) => item.value))
    : Math.min(...values.map((item) => item.value));
  const winners = values.filter((item) => item.value === winnerValue);
  if (winners.length > 1) {
    const label =
      field === 'price_vnd' ? 'giá' : field === 'per_m2' ? 'giá' : field === 'area_m2' ? 'diện tích' : 'số phòng ngủ';
    if (values.length > 2) {
      const winnerNames = winners.map((item) => `căn số ${item.home.image}`).join(' và ');
      const winnerLabel =
        field === 'per_m2'
          ? `Tính theo m², ${winnerNames} rẻ nhất, cùng giá: ${numericLabel(winners[0].home, field, winnerValue)}.`
          : `${winnerNames[0].toUpperCase()}${winnerNames.slice(1)} ${
              field === 'price_vnd'
                ? high
                  ? 'đắt nhất'
                  : 'rẻ nhất'
                : field === 'area_m2'
                  ? high
                    ? 'rộng nhất'
                    : 'nhỏ nhất'
                  : high
                    ? 'nhiều phòng ngủ nhất'
                    : 'ít phòng ngủ nhất'
            }, cùng ${label}: ${numericLabel(winners[0].home, field, winnerValue)}.`;
      const rest = values
        .filter((item) => !winners.some((winner) => winner.home === item.home))
        .map((item) => `căn số ${item.home.image} là ${numericLabel(item.home, field, item.value)}`)
        .join(', ');
      return `${winnerLabel}${rest ? ` Các căn còn lại: ${rest}.` : ''}${missing.length ? ` ${missing.map((home) => missingNumeric(home, field)).join(' ')}` : ''}`;
    }
    return field === 'per_m2'
      ? `Tính theo m², hai căn có giá bằng nhau: ${numericLabel(winners[0].home, field, winnerValue)}.`
      : `Hai căn có ${label} bằng nhau: ${numericLabel(winners[0].home, field, winnerValue)}.`;
  }
  const winner = winners[0];
  if (homes.filter((home) => home.readable).length > 2) {
    const rest = values
      .filter((item) => item.home !== winner.home)
      .map(
        (item) =>
          `căn số ${item.home.image}${field === 'per_m2' ? '' : ' là'} ${numericLabel(item.home, field, item.value)}`,
      )
      .join(', ');
    const winnerLabel =
      field === 'per_m2'
        ? `Tính theo m², căn số ${winner.home.image} rẻ nhất: ${numericLabel(winner.home, field, winner.value)}.`
        : `Căn số ${winner.home.image} ${
            field === 'price_vnd'
              ? high
                ? 'đắt nhất'
                : 'rẻ nhất'
              : field === 'area_m2'
                ? high
                  ? 'rộng nhất'
                  : 'nhỏ nhất'
                : high
                  ? 'nhiều phòng ngủ nhất'
                  : 'ít phòng ngủ nhất'
          }: ${numericLabel(winner.home, field, winner.value)}.`;
    return `${winnerLabel}${rest ? ` Các căn còn lại: ${rest}.` : ''}${missing.length ? ` ${missing.map((home) => missingNumeric(home, field)).join(' ')}` : ''}`;
  }
  const other = values.find((item) => item.home !== winner.home)!;
  const relation =
    field === 'price_vnd' || field === 'per_m2'
      ? high
        ? 'đắt hơn'
        : 'rẻ hơn'
      : field === 'area_m2'
        ? high
          ? 'rộng hơn'
          : 'nhỏ hơn'
        : high
          ? 'nhiều phòng ngủ hơn'
          : 'ít phòng ngủ hơn';
  const compared = numericLabel(other.home, field, other.value);
  const separator = field === 'per_m2' ? '' : ' là';
  const difference =
    field === 'price_vnd'
      ? ` (chênh ${priceLabel(Math.abs(winner.value - other.value), winner.home.transaction_type === 'Rent')})`
      : '';
  return `${field === 'per_m2' ? 'Tính theo m², căn số ' : 'Căn số '}${winner.home.image} ${relation}: ${numericLabel(winner.home, field, winner.value)}, so với căn số ${other.home.image}${separator} ${compared}${difference}.`;
}

function differenceComparison(homes: Home[], message: string) {
  const area = /diện tích|m²|m2/u.test(message) || /dien tich|m2/u.test(foldText(message));
  const field: NumericField = area ? 'area_m2' : 'price_vnd';
  const mixed = mixedTransactionReply(homes, field);
  if (mixed) return mixed;
  const values = homes
    .filter((home) => home.readable)
    .map((home) => ({ home, value: numericValue(home, field) }))
    .filter((item): item is { home: Home; value: number } => item.value !== null);
  const missing = homes.filter((home) => home.readable && numericValue(home, field) === null);
  if (missing.length || values.length < 2)
    return [
      ...missing.map((home) => missingNumeric(home, field)),
      ...values.map(({ home, value }) => `Căn số ${home.image}: ${numericLabel(home, field, value)}.`),
    ].join(' ');
  const max = Math.max(...values.map((item) => item.value));
  const min = Math.min(...values.map((item) => item.value));
  if (max === min)
    return `Hai căn có ${area ? 'diện tích' : 'giá'} bằng nhau: ${numericLabel(values[0].home, field, max)}.`;
  const amount =
    field === 'price_vnd' ? priceLabel(max - min, values[0].home.transaction_type === 'Rent') : areaLabel(max - min);
  if (values.length > 2) {
    const all = values
      .map(({ home, value }) => `căn số ${home.image} là ${numericLabel(home, field, value)}`)
      .join(', ');
    return `${area ? 'Căn rộng nhất và căn nhỏ nhất' : 'Căn đắt nhất và căn rẻ nhất'} chênh nhau ${amount}: ${all}.`;
  }
  return `Hai căn chênh nhau ${amount}: căn số ${values[0].home.image} là ${numericLabel(values[0].home, field, values[0].value)}, căn số ${values[1].home.image} là ${numericLabel(values[1].home, field, values[1].value)}.`;
}

export function comparison(result: PhotoFollowUp) {
  const homes = result.selected.length ? result.selected : result.homes;
  if (result.kind === 'cheapest') return numericComparison(homes, 'price_vnd', false);
  if (result.kind === 'expensive') return numericComparison(homes, 'price_vnd', true);
  if (result.kind === 'largest_area') return numericComparison(homes, 'area_m2', true);
  if (result.kind === 'smallest_area') return numericComparison(homes, 'area_m2', false);
  if (result.kind === 'most_bedrooms') return numericComparison(homes, 'bedrooms', true);
  if (result.kind === 'fewest_bedrooms') return numericComparison(homes, 'bedrooms', false);
  if (result.kind === 'per_m2') return numericComparison(homes, 'per_m2', false);
  if (result.kind === 'difference') return differenceComparison(homes, result.message);
  return comparisonLine(homes);
}
