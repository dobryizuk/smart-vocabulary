-- Daily AI requests per user, counted by the enrich Edge Function through take_ai_quota().
-- Run once in Dashboard -> SQL Editor.

create table public.ai_usage (
    user_id uuid not null references auth.users (id) on delete cascade,
    day date not null,
    count int not null default 0,
    primary key (user_id, day)
);

-- Users may read their own rows; there are no write policies, so only take_ai_quota() writes
alter table public.ai_usage enable row level security;

create policy "Users read their own AI usage" on public.ai_usage
    for select to authenticated
    using ((select auth.uid()) = user_id);

-- Takes one request from the calling user's quota for today (UTC): the requests left after it,
-- or -1 when the limit is reached. The upsert holds the row lock, so parallel calls cannot overshoot.
create or replace function public.take_ai_quota(daily_limit int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
    used int;
begin
    if auth.uid() is null then
        raise exception 'take_ai_quota needs a signed-in user';
    end if;

    insert into public.ai_usage as usage (user_id, day, count)
    select auth.uid(), (now() at time zone 'utc')::date, 1
    where daily_limit > 0
    on conflict (user_id, day) do update
        set count = usage.count + 1
        where usage.count < daily_limit
    returning usage.count into used;

    if used is null then
        return -1;
    end if;
    return daily_limit - used;
end;
$$;

revoke all on function public.take_ai_quota(int) from public, anon;
grant execute on function public.take_ai_quota(int) to authenticated;
