-- Migração: adiciona Masculino/Feminino na ficha (não apaga nada)
do $$ begin if (select estado from qmt.config) = 'sorteado' then raise exception 'Ja sorteado: resete antes'; end if; end $$;
alter table qmt.fichas add column if not exists genero text check (genero in ('M','F'));
drop function if exists public.qmt_cadastrar(text, text[]);
drop function if exists public.qmt_cadastrar(text, text[], text);
-- Lacrar a ficha.
create function public.qmt_cadastrar(p_nome text, p_presentes text[], p_genero text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  c        qmt.config;
  v_nome   text := regexp_replace(trim(coalesce(p_nome,'')), '\s+', ' ', 'g');
  v_pres   text[];
  v_animal text;
  v_codigo text;
  p        text;
begin
  perform qmt.freio('cadastro', 6, interval '10 minutes');

  select * into c from qmt.config where id = 1 for update;   -- fila única
  if c.estado <> 'aberto' then raise exception 'JA_SORTEADO'; end if;
  if qmt.total() >= qmt.limite() then raise exception 'LOTADO'; end if;

  if char_length(v_nome) < 2 or char_length(v_nome) > 30 then
    raise exception 'NOME_INVALIDO';
  end if;
  if exists (select 1 from qmt.fichas where nome_norm = qmt.normaliza(v_nome)) then
    raise exception 'NOME_REPETIDO';
  end if;

  if p_genero is not null and p_genero not in ('M', 'F') then raise exception 'GENERO_INVALIDO'; end if;  -- o site sempre manda; nulo só aceita pra não travar versão antiga em cache

  if p_presentes is null or coalesce(array_length(p_presentes, 1), 0) <> 4 then
    raise exception 'PRESENTES_INVALIDOS';
  end if;
  v_pres := array[]::text[];
  foreach p in array p_presentes loop
    p := regexp_replace(trim(coalesce(p,'')), '\s+', ' ', 'g');
    if char_length(p) < 3 or char_length(p) > 120 then
      raise exception 'PRESENTES_INVALIDOS';
    end if;
    v_pres := v_pres || p;
  end loop;

  select a.nome into v_animal
  from qmt.animais() a
  where a.nome not in (select animal from qmt.fichas)
  order by a.reserva, extensions.gen_random_bytes(4)
  limit 1;

  loop
    v_codigo := qmt.novo_codigo();
    exit when not exists (select 1 from qmt.fichas where codigo = v_codigo);
  end loop;

  insert into qmt.fichas (nome, nome_norm, animal, codigo, presentes, genero)
  values (v_nome, qmt.normaliza(v_nome), v_animal, v_codigo, v_pres, p_genero);

  return json_build_object('animal', v_animal, 'codigo', v_codigo,
                           'total', qmt.total(), 'limite', qmt.limite());
end $$;


-- "Já preenchi": cada um só vê a própria ficha e os 4 presentes do par (sem saber quem é).
create or replace function public.qmt_consultar(p_codigo text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  c   qmt.config;
  eu  qmt.fichas;
  par qmt.fichas;
  f   record;
begin
  perform qmt.freio('consulta', 20, interval '10 minutes');
  select * into c from qmt.config where id = 1;
  select * into eu from qmt.fichas where codigo = qmt.limpa_codigo(p_codigo);
  -- não usa raise aqui: assim a tentativa errada continua contando no freio
  if eu.id is null then return json_build_object('erro', 'CODIGO_NAO_ACHADO'); end if;

  if c.estado <> 'sorteado' or eu.par_id is null then
    return json_build_object('estado', 'aguardando', 'animal', eu.animal,
                             'nome', eu.nome,
                             'total', qmt.total(), 'limite', qmt.limite());
  end if;

  select * into par from qmt.fichas where id = eu.par_id;
  select * into f from qmt.frases() x where x.num = eu.frase_num;

  return json_build_object(
    'estado',      'sorteado',
    'nome',        eu.nome,
    'animal',      eu.animal,
    'papel',       eu.papel,
    'minha_frase', case when eu.papel = 'pergunta' then f.pergunta else f.resposta end,
    -- de propósito NÃO devolve o animal nem a frase do par: o mistério fica pra revelação
    'par_genero',  par.genero,
    'par_presentes', to_json(par.presentes));
end $$;


create or replace function public.qmt_admin_painel(p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare c qmt.config; v_total int;
begin
  perform qmt.exige_admin(p_token);
  select * into c from qmt.config where id = 1;
  v_total := qmt.total();
  return json_build_object(
    'estado', case when c.estado = 'sorteado' then 'sorteado'
                   when v_total = qmt.limite() then 'pronto'
                   else 'aguardando' end,
    'total',  v_total,
    'limite', qmt.limite(),
    'sorteado_em', c.sorteado_em,
    'fichas', coalesce((
       select json_agg(json_build_object(
                'id', f.id, 'nome', f.nome, 'animal', f.animal, 'codigo', f.codigo,
                'presentes', f.presentes, 'genero', f.genero, 'criado_em', f.criado_em)
              order by f.criado_em)
       from qmt.fichas f), '[]'::json),
    'pares', coalesce((
       select json_agg(json_build_object(
                'num', fr.num,
                'pergunta_frase', fr.pergunta, 'resposta_frase', fr.resposta,
                'pergunta_nome', p.nome, 'pergunta_animal', p.animal, 'pergunta_genero', p.genero,
                'resposta_nome', r.nome, 'resposta_animal', r.animal, 'resposta_genero', r.genero)
              order by fr.num)
       from qmt.fichas p
       join qmt.fichas r on r.id = p.par_id
       join qmt.frases() fr on fr.num = p.frase_num
       where p.papel = 'pergunta'), '[]'::json));
end $$;


revoke all on function public.qmt_cadastrar(text, text[], text) from public, authenticated;
grant execute on function public.qmt_cadastrar(text, text[], text) to anon;
notify pgrst, 'reload schema';
select (select count(*) from qmt.fichas) fichas, (select pin_hash is not null from qmt.config) pin_mantido,
  has_function_privilege('anon','public.qmt_cadastrar(text, text[], text)','execute') anon_pode_cadastrar,
  has_function_privilege('authenticated','public.qmt_cadastrar(text, text[], text)','execute') auth_pode;
