-- Regra de descarte: só as N melhores rodadas de cada jogador contam na classificação.
--
-- Ex: liga de 8 rodadas com counted_rounds = 6
--   - jogou até 6 rodadas  -> todas contam
--   - jogou 7 rodadas      -> descarta o pior resultado (a ausência é o outro descarte)
--   - jogou as 8 rodadas   -> descarta os 2 piores resultados
-- counted_rounds = null significa "sem descarte" (todas as rodadas contam).

alter table public.league_seasons
  add column if not exists counted_rounds int check (counted_rounds is null or counted_rounds > 0);

-- A 1ª Liga já foi jogada com essa regra (8 rodadas, valem as 6 melhores).
update public.league_seasons
set counted_rounds = 6
where id = '10027bde-7efb-4a34-b47f-917325b55cfc';

-- A view muda o significado de total_points (agora é a pontuação que conta, já com
-- descarte), então é recriada do zero em vez de "create or replace".
--   total_points   -> soma das N melhores rodadas (o que vale pra classificação)
--   raw_points     -> soma de todas as rodadas jogadas, sem descarte
--   dropped_rounds -> quantas rodadas jogadas foram descartadas
--   counted_wins   -> vitórias somente nas rodadas que contam (critério de desempate)
drop view if exists public.league_standings;

create view public.league_standings as
with ranked as (
  select
    lr.season_id,
    res.player_id,
    res.wins,
    res.losses,
    res.points,
    row_number() over (
      partition by lr.season_id, res.player_id
      order by res.points desc, lr.round_number asc
    ) as rank_in_player
  from public.league_results res
  join public.league_rounds lr on lr.id = res.round_id
),
flagged as (
  select
    r.*,
    (s.counted_rounds is null or r.rank_in_player <= s.counted_rounds) as counts
  from ranked r
  join public.league_seasons s on s.id = r.season_id
)
select
  s.id as season_id,
  s.name as season_name,
  s.total_rounds,
  s.is_active as season_is_active,
  p.id as player_id,
  p.name as player_name,
  count(*) as rounds_played,
  coalesce(sum(f.wins), 0) as total_wins,
  coalesce(sum(f.losses), 0) as total_losses,
  coalesce(sum(f.points) filter (where f.counts), 0) as total_points,
  s.counted_rounds,
  coalesce(sum(f.points), 0) as raw_points,
  count(*) filter (where not f.counts) as dropped_rounds,
  coalesce(sum(f.wins) filter (where f.counts), 0) as counted_wins
from flagged f
join public.league_seasons s on s.id = f.season_id
join public.league_players p on p.id = f.player_id
group by s.id, s.name, s.total_rounds, s.is_active, s.counted_rounds, p.id, p.name
order by s.id, total_points desc, counted_wins desc, p.name asc;

grant select on public.league_standings to anon, authenticated;
