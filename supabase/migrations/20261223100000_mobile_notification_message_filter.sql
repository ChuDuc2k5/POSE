begin;

create or replace function pose_private.mobile_notifications(p_kind text,p_cursor text,p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
  next_cursor text;
  unread integer;
  cursor_created timestamptz;
  cursor_id uuid;
  page_last record;
begin
  if uid is null or (select pose_private.pose_access_context()->>'role') not in ('User','Sales') then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_kind is not null and p_kind not in ('appointment','lead','inquiry','property','system','message') then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  if p_cursor is not null then
    if p_cursor !~ '^[^|]+\|[0-9a-fA-F-]{36}$' then
      raise exception 'INVALID_INPUT' using errcode='22023';
    end if;
    begin
      cursor_created:=split_part(p_cursor,'|',1)::timestamptz;
      cursor_id:=split_part(p_cursor,'|',2)::uuid;
    exception when others then
      raise exception 'INVALID_INPUT' using errcode='22023';
    end;
  end if;
  select count(*) into unread
    from public.notifications
    where user_id=uid and deleted_at is null and read_at is null;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb)
    into result
    from (
      select * from public.notifications n
      where n.user_id=uid and n.deleted_at is null
        and (p_kind is null or n.kind=p_kind)
        and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
      order by n.created_at desc,n.id desc
      limit p_limit
    ) x;
  select x.created_at,x.id into page_last
    from (
      select n.created_at,n.id
      from public.notifications n
      where n.user_id=uid and n.deleted_at is null
        and (p_kind is null or n.kind=p_kind)
        and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
      order by n.created_at desc,n.id desc
      limit p_limit
    ) x
    order by x.created_at asc,x.id asc
    limit 1;
  if page_last.id is not null and (select count(*) from (
    select 1 from public.notifications n
    where n.user_id=uid and n.deleted_at is null
      and (p_kind is null or n.kind=p_kind)
      and (p_cursor is null or (n.created_at,n.id)<(cursor_created,cursor_id))
    limit p_limit
  ) page)=p_limit then
    next_cursor:=page_last.created_at::text||'|'||page_last.id::text;
  end if;
  return jsonb_build_object('items',result,'nextCursor',next_cursor,'unreadCount',unread);
end $$;

commit;
