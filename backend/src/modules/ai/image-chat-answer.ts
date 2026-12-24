import { systemClient } from '../supabase/supabase.service.js';
import { catalogDatabaseError, catalogJson } from '../catalog/catalog.service.js';
import { identity, retrieveCodes } from './ai.service.js';
import { abusiveReply, type Evidence } from './guard.js';
import { validCriteria } from './criteria-memory.js';
import { marketSummary, priceComparisonQuestion } from './market.js';
import { shortListingName } from './display.js';
import { filtersFor, similar } from './image-chat-matching.js';
import { criteriaFor, historyMessage } from './image-chat-history.js';
import {
  chooseRelation,
  comparisonColumns,
  highlights,
  imageEvidence,
  imageReply,
  mergeImages,
  type ImageListing,
  type ImageMode,
} from './image-chat.logic.js';

export type ImageChatInput = {
  listings: ImageListing[];
  relation: 'same' | 'different' | 'unsure';
  mode: ImageMode;
  message: string;
  sessionId: string;
  store: boolean;
};
export async function commitAbusive(who: Awaited<ReturnType<typeof identity>>, input: ImageChatInput) {
  const committed = await systemClient().rpc('pose_system_ai_commit_chat', {
    p_session: input.sessionId,
    p_user: who.session!.user.id,
    p_hash: null,
    p_store: input.store,
    p_message: input.message,
    p_reply: abusiveReply,
    p_sources: [],
    p_actions: [],
    p_fields: {},
    p_score: null,
  });
  if (committed.error) return catalogDatabaseError(committed.error);
  return catalogJson({
    session: committed.data,
    status: 'ok',
    reply: abusiveReply,
    scope: 'in_scope',
    listings: input.listings,
    relation: 'same',
    comparison: null,
    sources: [],
    related: [],
    criteria: {},
    blocked: false,
    proposals: [],
    pending_actions: [],
  });
}
export async function answerImageChat(who: Awaited<ReturnType<typeof identity>>, input: ImageChatInput) {
  const usable = input.listings.filter((item) => item.is_property && item.readable),
    relation = chooseRelation(input.listings, input.mode, input.relation);
  const status = usable.length
    ? usable.length > 1 && relation === 'unsure'
      ? 'needs_grouping'
      : 'ok'
    : input.listings.some((item) => !item.readable)
      ? 'unreadable'
      : input.listings.some((item) => !item.is_property)
        ? 'not_property'
        : 'unreadable';
  const merged =
    relation === 'same' && usable.length > 1 ? mergeImages(usable) : { item: usable[0], disagreements: [] as string[] };
  const grouped = usable.length && relation === 'same' && usable.length > 1 ? [merged.item] : usable;
  const matchedRows: (Evidence | undefined)[] =
    status === 'needs_grouping'
      ? []
      : await Promise.all(
          grouped.map(async (item) => {
            if (!item?.code) return undefined;
            try {
              return (await retrieveCodes([item.code])).find(
                (row) => row.code.toLowerCase() === item.code!.toLowerCase(),
              );
            } catch {
              return undefined;
            }
          }),
        );
  const evidence = grouped.map((item, index) => imageEvidence(item, index + 1, matchedRows[index]));
  const columns = status === 'ok' ? comparisonColumns(grouped, evidence) : [],
    comparison = highlights(columns);
  const similarResult =
    status === 'ok'
      ? await similar(
          grouped.map((item, index) =>
            matchedRows[index]
              ? {
                  ...item,
                  transaction_type: matchedRows[index]!.transaction_type || null,
                  property_type: (matchedRows[index]!.property_type as ImageListing['property_type']) || null,
                  price_vnd: matchedRows[index]!.price,
                  area_m2: matchedRows[index]!.area ?? null,
                  bedrooms: matchedRows[index]!.bedrooms ?? null,
                  location: matchedRows[index]!.location || null,
                }
              : item,
          ),
          matchedRows.filter((row): row is Evidence => Boolean(row)),
        )
      : { related: [], unavailable: false, insufficient: false };
  const badImages = input.listings.filter((item) => !item.is_property || !item.readable).map(badImageLine);
  const hasUnknownArea = grouped.some((item, index) => {
    const areaSource = matchedRows[index] ? { ...item, location: matchedRows[index]!.location || null } : item;
    return filtersFor(areaSource)._locationRecognised === false;
  });
  const suggestionState = similarResult.related.length
    ? 'some'
    : similarResult.unavailable
      ? 'unavailable'
      : hasUnknownArea
        ? 'area_unknown'
        : similarResult.insufficient
          ? 'insufficient'
          : 'empty';
  let reply =
    status === 'needs_grouping'
      ? [
          'Đây là các căn khác nhau hay cùng một căn?',
          ...input.listings.filter((item) => !item.is_property || !item.readable).map(badImageLine),
        ].join('\n')
      : imageReply(
          grouped,
          evidence,
          merged.disagreements,
          similarResult.related,
          status,
          columns,
          comparison,
          suggestionState,
          status === 'unreadable' || status === 'not_property' ? [] : badImages,
        );
  const notes = grouped.flatMap((item, index) =>
    matchedRows[index] &&
    item.price_vnd !== null &&
    matchedRows[index]!.price !== null &&
    item.price_vnd !== matchedRows[index]!.price
      ? [`Giá trong ảnh căn số ${item.image} khác với giá trong TERAVA; mình dùng giá TERAVA để đối chiếu.`]
      : [],
  );
  if (notes.length) reply = `${reply}\n${notes.join('\n')}`;
  const summary =
    input.message &&
    priceComparisonQuestion(input.message) &&
    grouped.length === 1 &&
    columns[0]?.transaction_type === 'Sale' &&
    columns[0].price &&
    columns[0].area
      ? await marketSummary(
          {
            transaction_type: 'Sale',
            property_type: columns[0].property_type || undefined,
            location: columns[0].location,
            area: columns[0].area,
          },
          'per_m2',
        ).catch(() => '')
      : '';
  if (
    input.message &&
    priceComparisonQuestion(input.message) &&
    grouped.length === 1 &&
    columns[0]?.transaction_type === 'Sale'
  )
    reply = `${reply}\n${summary || 'Hiện TERAVA chưa có đủ tin cùng loại trong khu vực để so sánh giá.'}`;
  return commitAnswer(
    who,
    input,
    reply.slice(0, 8000),
    status,
    relation,
    grouped,
    matchedRows,
    columns,
    comparison,
    similarResult.related,
  );
}
async function commitAnswer(
  who: Awaited<ReturnType<typeof identity>>,
  input: ImageChatInput,
  reply: string,
  status: string,
  relation: 'same' | 'different' | 'unsure',
  grouped: ImageListing[],
  matchedRows: (Evidence | undefined)[],
  columns: ReturnType<typeof comparisonColumns>,
  comparison: { kind: string; number: number }[],
  related: Evidence[],
) {
  const sources = matchedRows.flatMap((row, index) =>
    row
      ? [{ ...row, name: shortListingName(row.name), number: grouped[index].image, source_type: 'Property' as const }]
      : [],
  );
  const relatedCards = related.map((row, index) => ({
    ...row,
    name: shortListingName(row.name),
    number: index + 1,
    source_type: 'Property' as const,
  }));
  const payload = {
    p_session: input.sessionId,
    p_user: who.session!.user.id,
    p_hash: null,
    p_store: input.store,
    p_message: historyMessage(input.message, input.listings, matchedRows, grouped),
    p_reply: reply,
    p_sources: [...sources, ...relatedCards],
    p_actions: [],
    p_fields: {},
    p_score: null,
  };
  let committed = await systemClient().rpc('pose_system_ai_commit_chat', payload);
  if (
    committed.error &&
    (['22023', '22P02', '23514', '23502', '22003'].includes(committed.error.code || '') ||
      /INVALID_INPUT|invalid input/i.test(committed.error.message || ''))
  )
    committed = await systemClient().rpc('pose_system_ai_commit_chat', { ...payload, p_sources: [] });
  if (committed.error) return catalogDatabaseError(committed.error);
  const criteria = grouped.length === 1 ? criteriaFor(grouped[0], matchedRows[0]) : {};
  return catalogJson({
    session: committed.data,
    status,
    reply,
    scope: 'in_scope',
    listings: input.listings,
    relation,
    comparison: status === 'ok' ? { columns, highlights: comparison } : null,
    sources,
    related: relatedCards,
    criteria: validCriteria(criteria) ? criteria : {},
    ...(status === 'needs_grouping'
      ? {
          clarify: {
            needed: true,
            question: 'Đây là các căn khác nhau hay cùng một căn?',
            options: ['Các căn khác nhau', 'Cùng một căn'],
          },
        }
      : {}),
    blocked: false,
    proposals: [],
    pending_actions: [],
  });
}
function badImageLine(item: ImageListing) {
  return `Ảnh ${item.image} ${!item.readable ? 'bị mờ, mình chưa đọc được.' : 'không phải ảnh bất động sản.'}`;
}
