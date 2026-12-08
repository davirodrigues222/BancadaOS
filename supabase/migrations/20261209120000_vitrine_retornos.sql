-- =====================================================================
-- Aparelhos à venda: retorno em garantia (fase 3)
--
-- Requer 20261208090000_vitrine_aparelhos.sql, 20261208150000_vitrine_vendas.sql e
-- 20261209090000_lojas_dados_proprios.sql. Pode ser executada de novo sem perder dados.
--
-- Fluxo do retorno (R0001, R0002...):
--   ABERTO ──conserto──> EM_CONSERTO ──pronto──> AGUARDANDO_RETIRADA ──entregar──> CONCLUIDO   (cliente aguarda)
--   ABERTO / EM_CONSERTO / AGUARDANDO_RETIRADA ──troca ou devolução──> AGUARDANDO_DESTINO
--   AGUARDANDO_DESTINO (pode passar por EM_CONSERTO) ──destino──> CONCLUIDO
--     destino: ESTOQUE (volta ao anúncio), REVITRINE (anúncio novo com preço menor e defeito informado) ou
--              REPASSE (anúncio só da vitrine de lojista, categoria "Repasse", com o valor de repasse)
--   ABERTO ──cancelar──> CANCELADO (aberto por engano)
--
-- Regras:
--   * só abre dentro da garantia da loja (garantia do fabricante: 90 dias da garantia legal); vencida não abre.
--   * custos do retorno (peça, mão de obra, terceiro) abatem o lucro da venda no mês em que são lançados;
--     podem ficar sem valor ("pendente de valores").
--   * troca: o aparelho novo sai do estoque com garantia nova a partir da troca; a diferença entra (ou sai)
--     no caixa no dia da troca, com forma de pagamento.
--   * devolução do dinheiro: só administrador (ou com a liberação dele); sai do caixa no dia.
--   * venda com retorno não pode ser editada nem cancelada (cancele o retorno aberto por engano antes).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Defeito informado e repasse no anúncio; defeito gravado no item vendido (sai no termo)
-- ---------------------------------------------------------------------
alter table public.vitrine_anuncios add column if not exists defeito text;
alter table public.vitrine_anuncios add column if not exists repasse boolean not null default false;
alter table public.vitrine_venda_itens add column if not exists defeito text;

create or replace function public.tg_vitrine_item_defeito()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.defeito is null and new.id_anuncio is not null then
    select nullif(btrim(a.defeito), '') into new.defeito from public.vitrine_anuncios a where a.id_anuncio = new.id_anuncio;
  end if;
  return new;
end;
$$;
drop trigger if exists vitrine_item_defeito on public.vitrine_venda_itens;
create trigger vitrine_item_defeito before insert on public.vitrine_venda_itens
  for each row execute function public.tg_vitrine_item_defeito();

-- Defeito e repasse do anúncio (Aparelhos à venda › editar)
create or replace function public.definir_defeito_anuncio_vitrine(p_id_anuncio uuid, p_defeito text, p_repasse boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao_aparelhos();
  update public.vitrine_anuncios
     set defeito = left(nullif(btrim(coalesce(p_defeito, '')), ''), 500),
         repasse = coalesce(p_repasse, false),
         venda_lojista = case when coalesce(p_repasse, false) then true else venda_lojista end,
         valor_lojista = case when coalesce(p_repasse, false) then coalesce(valor_lojista, valor_cliente) else valor_lojista end,
         atualizado_em = now()
   where id_anuncio = p_id_anuncio and user_id = public.conta_atual();
  if not found then
    raise exception 'Aparelho não encontrado.';
  end if;
end;
$$;
revoke all on function public.definir_defeito_anuncio_vitrine(uuid, text, boolean) from public, anon;
grant execute on function public.definir_defeito_anuncio_vitrine(uuid, text, boolean) to authenticated;

drop view if exists public.vitrine_anuncios_lista;
create view public.vitrine_anuncios_lista with (security_barrier = true) as
  select a.id_anuncio, a.id_loja, l.nome as loja_nome,
         a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.descricao, a.acessorios, a.observacao_interna,
         a.valor_cliente, a.venda_lojista, a.valor_lojista, a.visivel, a.criado_em, a.atualizado_em,
         coalesce(u.disponiveis, 0) as disponiveis,
         coalesce(u.vendidas, 0)    as vendidas,
         coalesce(u.em_garantia, 0) as em_garantia,
         u.bateria_min, u.bateria_max,
         case when public.pode_ver_custos() then u.custo_disponiveis end as custo_disponiveis,
         a.revisar, a.defeito, a.repasse
    from public.vitrine_anuncios a
    left join public.lojas l on l.id_loja = a.id_loja
    left join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL') as disponiveis,
             count(*) filter (where x.status = 'VENDIDO')    as vendidas,
             count(*) filter (where x.status = 'GARANTIA')   as em_garantia,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max,
             sum(x.custo) filter (where x.status = 'DISPONIVEL')   as custo_disponiveis
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u on true
   where a.user_id = public.conta_atual();
revoke all on public.vitrine_anuncios_lista from anon;
grant select on public.vitrine_anuncios_lista to authenticated;

drop view if exists public.vitrine_venda_itens_lista;
create view public.vitrine_venda_itens_lista with (security_barrier = true) as
  select i.id_item, i.id_venda, i.id_unidade, i.id_anuncio, i.marca, i.modelo, i.armazenamento, i.cor, i.condicao,
         i.imei, i.bateria, i.valor,
         case when public.pode_ver_custos() then i.custo end as custo,
         i.garantia_dias, i.garantia_fabricante, i.garantia_ate, i.defeito
    from public.vitrine_venda_itens i
   where i.user_id = public.conta_atual() and public.pode_ver_vendas_vitrine();
revoke all on public.vitrine_venda_itens_lista from anon;
grant select on public.vitrine_venda_itens_lista to authenticated;

-- Vitrines públicas: defeito informado; repasse só na vitrine de lojista
create or replace function public.anuncio_publico_vitrine(p_id_anuncio uuid, p_lojista boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', a.id_anuncio,
    'marca', coalesce(a.marca, ''),
    'modelo', a.modelo,
    'armazenamento', coalesce(a.armazenamento, ''),
    'cor', coalesce(a.cor, ''),
    'condicao', a.condicao,
    'descricao', coalesce(a.descricao, ''),
    'acessorios', coalesce(a.acessorios, ''),
    'defeito', coalesce(a.defeito, ''),
    'repasse', a.repasse,
    'valor', case when p_lojista then a.valor_lojista else a.valor_cliente end,
    'disponivel', u.disponiveis > 0,
    'bateria_min', u.bateria_min,
    'bateria_max', u.bateria_max,
    'criado_em', a.criado_em,
    'fotos', coalesce((
      select jsonb_agg(f.caminho order by f.ordem, f.criado_em)
        from public.vitrine_fotos f
       where f.id_anuncio = a.id_anuncio and f.enviada
    ), '[]'::jsonb)
  )
    from public.vitrine_anuncios a
    cross join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL') as disponiveis,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u
   where a.id_anuncio = p_id_anuncio
$$;
revoke all on function public.anuncio_publico_vitrine(uuid, boolean) from public, anon, authenticated;

create or replace function public.consultar_vitrine(p_token text, p_id_anuncio uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_link public.vitrine_links;
  v_lista jsonb;
  v_um    jsonb;
begin
  if p_token is null or length(p_token) <> 24 then
    return null;
  end if;
  select * into v_link from public.vitrine_links where token = p_token and tipo = 'CLIENTE';
  if not found then
    return null;
  end if;

  if p_id_anuncio is not null then
    select public.anuncio_publico_vitrine(a.id_anuncio, false) into v_um
      from public.vitrine_anuncios a
     where a.id_anuncio = p_id_anuncio and a.user_id = v_link.user_id
       and a.id_loja is not distinct from v_link.id_loja and a.visivel and not a.repasse;
    return jsonb_build_object('loja', public.loja_da_vitrine(v_link.user_id, v_link.id_loja), 'anuncio', v_um);
  end if;

  select coalesce(jsonb_agg(public.anuncio_publico_vitrine(a.id_anuncio, false) order by a.criado_em desc), '[]'::jsonb)
    into v_lista
    from public.vitrine_anuncios a
   where a.user_id = v_link.user_id and a.id_loja is not distinct from v_link.id_loja and a.visivel and not a.repasse
     and exists (select 1 from public.vitrine_unidades x where x.id_anuncio = a.id_anuncio and x.status = 'DISPONIVEL');
  return jsonb_build_object('loja', public.loja_da_vitrine(v_link.user_id, v_link.id_loja), 'anuncios', v_lista);
end;
$$;
revoke all on function public.consultar_vitrine(text, uuid) from public;

-- ---------------------------------------------------------------------
-- 2. Retornos
-- ---------------------------------------------------------------------
create table if not exists public.vitrine_retornos (
  id_retorno           uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  numero               integer not null,
  id_loja              uuid references public.lojas (id_loja) on delete set null,
  id_venda             uuid references public.vitrine_vendas (id_venda) on delete set null,
  id_item              uuid references public.vitrine_venda_itens (id_item) on delete set null,
  id_retorno_origem    uuid references public.vitrine_retornos (id_retorno) on delete set null, -- aparelho que veio numa troca
  id_unidade           uuid references public.vitrine_unidades (id_unidade) on delete set null,
  id_anuncio           uuid references public.vitrine_anuncios (id_anuncio) on delete set null,
  id_vendedor          uuid,
  vendedor_nome        text,
  cliente_nome         text not null,
  cliente_whatsapp     text,
  aparelho             text not null,
  imei                 text,
  valor_pago           numeric(12, 2) not null default 0,
  garantia_ate         date,
  defeito_relatado     text not null,
  estado_entrada       text,
  acessorios_entrada   text,
  tipo                 text check (tipo in ('CONSERTO', 'TROCA', 'DEVOLUCAO')),
  status               text not null default 'ABERTO'
                       check (status in ('ABERTO', 'EM_CONSERTO', 'AGUARDANDO_RETIRADA', 'AGUARDANDO_DESTINO', 'CONCLUIDO', 'CANCELADO')),
  solucao              text,
  -- Troca por outro aparelho
  id_unidade_nova      uuid references public.vitrine_unidades (id_unidade) on delete set null,
  troca_aparelho       text,
  troca_imei           text,
  troca_valor          numeric(12, 2),
  troca_credito        numeric(12, 2),
  troca_garantia_dias  integer,
  troca_garantia_fabricante boolean,
  troca_garantia_ate   date,
  -- Dinheiro do retorno (diferença da troca: + cliente pagou, − loja pagou; devolução: valor devolvido)
  diferenca            numeric(12, 2) not null default 0,
  pagamentos           jsonb not null default '[]'::jsonb,
  forma_pagamento      text,
  valor_taxas          numeric(12, 2) not null default 0,
  valor_devolvido      numeric(12, 2) not null default 0,
  data_resolucao       date,
  custo_unidade_original numeric(12, 2),
  custo_unidade_nova   numeric(12, 2),
  -- Custos do conserto [{id, descricao, valor (null = pendente), data}]
  custos               jsonb not null default '[]'::jsonb,
  -- Destino do aparelho que ficou com a loja
  destino              text check (destino in ('ESTOQUE', 'REVITRINE', 'REPASSE')),
  id_anuncio_destino   uuid references public.vitrine_anuncios (id_anuncio) on delete set null,
  valor_destino        numeric(12, 2),
  defeito_destino      text,
  historico            jsonb not null default '[]'::jsonb,
  criado_em            timestamptz not null default now(),
  criado_por           text,
  concluido_em         timestamptz,
  unique (user_id, numero)
);
create index if not exists vitrine_retornos_por_conta on public.vitrine_retornos (user_id, criado_em desc);
create index if not exists vitrine_retornos_por_venda on public.vitrine_retornos (id_venda);
create index if not exists vitrine_retornos_por_item on public.vitrine_retornos (id_item);

create table if not exists public.contador_retornos_vitrine (
  user_id uuid primary key references auth.users (id) on delete cascade,
  ultimo  integer not null default 0
);

alter table public.vitrine_retornos enable row level security;
alter table public.contador_retornos_vitrine enable row level security;
revoke all on public.vitrine_retornos from anon, authenticated;
revoke all on public.contador_retornos_vitrine from anon, authenticated;

drop view if exists public.vitrine_retornos_lista;
create view public.vitrine_retornos_lista with (security_barrier = true) as
  select r.id_retorno, r.numero, r.id_loja, l.nome as loja_nome, r.id_venda, v.numero as venda_numero, v.data_venda,
         r.id_item, r.id_retorno_origem, r.id_unidade, r.id_anuncio, r.id_vendedor, r.vendedor_nome,
         r.cliente_nome, r.cliente_whatsapp, r.aparelho, r.imei, r.valor_pago, r.garantia_ate,
         r.defeito_relatado, r.estado_entrada, r.acessorios_entrada, r.tipo, r.status, r.solucao,
         r.id_unidade_nova, r.troca_aparelho, r.troca_imei, r.troca_valor, r.troca_credito, r.troca_garantia_dias,
         r.troca_garantia_fabricante, r.troca_garantia_ate,
         r.diferenca, r.pagamentos, r.forma_pagamento, r.valor_taxas, r.valor_devolvido, r.data_resolucao,
         case when public.pode_ver_custos() then r.custo_unidade_original end as custo_unidade_original,
         case when public.pode_ver_custos() then r.custo_unidade_nova end as custo_unidade_nova,
         case when public.pode_ver_custos() then r.custos else '[]'::jsonb end as custos,
         -- Sem acesso financeiro: só se há valor pendente
         exists (select 1 from jsonb_array_elements(r.custos) c where c -> 'valor' is null or c -> 'valor' = 'null'::jsonb) as custos_pendentes,
         r.destino, r.id_anuncio_destino, r.valor_destino, r.defeito_destino, r.historico,
         r.criado_em, r.criado_por, r.concluido_em
    from public.vitrine_retornos r
    left join public.lojas l on l.id_loja = r.id_loja
    left join public.vitrine_vendas v on v.id_venda = r.id_venda
   where r.user_id = public.conta_atual() and public.pode_ver_vendas_vitrine();
revoke all on public.vitrine_retornos_lista from anon;
grant select on public.vitrine_retornos_lista to authenticated;

-- Venda com retorno não pode ser editada (os itens seriam refeitos) nem cancelada
create or replace function public.tg_vitrine_item_com_retorno()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num integer;
begin
  select r.numero into v_num from public.vitrine_retornos r where r.id_item = old.id_item and r.status <> 'CANCELADO' limit 1;
  if v_num is not null then
    raise exception 'Esta venda tem o retorno em garantia R%: não pode ser editada.', lpad(v_num::text, 4, '0');
  end if;
  return old;
end;
$$;
drop trigger if exists vitrine_item_com_retorno on public.vitrine_venda_itens;
create trigger vitrine_item_com_retorno before delete on public.vitrine_venda_itens
  for each row execute function public.tg_vitrine_item_com_retorno();

create or replace function public.tg_vitrine_venda_com_retorno()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num integer;
begin
  if new.status = 'CANCELADA' and old.status <> 'CANCELADA' then
    select r.numero into v_num from public.vitrine_retornos r where r.id_venda = old.id_venda and r.status <> 'CANCELADO' limit 1;
    if v_num is not null then
      raise exception 'Esta venda tem o retorno em garantia R%: não pode ser cancelada.', lpad(v_num::text, 4, '0');
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists vitrine_venda_com_retorno on public.vitrine_vendas;
create trigger vitrine_venda_com_retorno before update of status on public.vitrine_vendas
  for each row execute function public.tg_vitrine_venda_com_retorno();

-- Dia de hoje no Brasil
create or replace function public.hoje_brasil()
returns date
language sql
stable
as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Entrada no histórico do retorno
create or replace function public.historico_retorno(p_texto text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_array(jsonb_build_object('em', now(), 'por', public.nome_operador_atual(), 'texto', p_texto))
$$;
revoke all on function public.historico_retorno(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Abrir o retorno
-- p_dados: {id_item | id_retorno_origem, defeito_relatado, estado_entrada, acessorios_entrada}
-- ---------------------------------------------------------------------
create or replace function public.abrir_retorno_vitrine(p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta   uuid := public.conta_atual();
  v_autor   text := public.nome_operador_atual();
  v_id      uuid := gen_random_uuid();
  v_numero  integer;
  v_defeito text := btrim(coalesce(p_dados ->> 'defeito_relatado', ''));
  v_item    record;
  v_orig    record;
  v_venda   record;
  v_unid    uuid;
  v_anuncio uuid;
  v_ate     date;
  v_valor   numeric;
  v_aparelho text;
  v_imei    text;
  v_status  text;
begin
  perform public.exigir_permissao_aparelhos();
  if length(v_defeito) < 3 or length(v_defeito) > 1000 then
    raise exception 'Descreva o defeito relatado pelo cliente (de 3 a 1000 caracteres).';
  end if;

  if nullif(p_dados ->> 'id_item', '') is not null then
    select i.*, v.status as status_venda, v.id_loja, v.cliente_nome, v.cliente_whatsapp, v.data_venda,
           v.id_vendedor, v.vendedor_nome, v.id_venda as venda
      into v_item
      from public.vitrine_venda_itens i
      join public.vitrine_vendas v on v.id_venda = i.id_venda
     where i.id_item = (p_dados ->> 'id_item')::uuid and i.user_id = v_conta;
    if not found then
      raise exception 'Aparelho vendido não encontrado.';
    end if;
    if v_item.status_venda <> 'CONCLUIDA' then
      raise exception 'Esta venda foi cancelada.';
    end if;
    v_unid := v_item.id_unidade;
    v_anuncio := v_item.id_anuncio;
    v_valor := v_item.valor;
    v_aparelho := btrim(concat_ws(' ', v_item.marca, v_item.modelo, v_item.armazenamento, v_item.cor));
    v_imei := v_item.imei;
    -- Garantia do fabricante: a loja responde pelos 90 dias da garantia legal
    v_ate := coalesce(v_item.garantia_ate, case when v_item.garantia_fabricante then v_item.data_venda + 90 end);
    if exists (select 1 from public.vitrine_retornos r where r.id_item = v_item.id_item and r.status not in ('CONCLUIDO', 'CANCELADO')) then
      raise exception 'Este aparelho já tem um retorno em andamento.';
    end if;
    if exists (select 1 from public.vitrine_retornos r where r.id_item = v_item.id_item and r.tipo in ('TROCA', 'DEVOLUCAO') and r.status <> 'CANCELADO') then
      raise exception 'Este aparelho já foi trocado ou devolvido em outro retorno.';
    end if;
    select v_item.venda as id_venda, v_item.id_loja as id_loja, v_item.cliente_nome as cliente_nome,
           v_item.cliente_whatsapp as cliente_whatsapp, v_item.id_vendedor as id_vendedor, v_item.vendedor_nome as vendedor_nome
      into v_venda;
  elsif nullif(p_dados ->> 'id_retorno_origem', '') is not null then
    -- Aparelho que o cliente levou numa troca de garantia
    select * into v_orig from public.vitrine_retornos r
     where r.id_retorno = (p_dados ->> 'id_retorno_origem')::uuid and r.user_id = v_conta and r.tipo = 'TROCA' and r.status <> 'CANCELADO';
    if not found then
      raise exception 'Troca de garantia não encontrada.';
    end if;
    v_unid := v_orig.id_unidade_nova;
    select x.id_anuncio into v_anuncio from public.vitrine_unidades x where x.id_unidade = v_unid;
    v_valor := v_orig.troca_valor;
    v_aparelho := v_orig.troca_aparelho;
    v_imei := v_orig.troca_imei;
    v_ate := coalesce(v_orig.troca_garantia_ate, case when v_orig.troca_garantia_fabricante then v_orig.data_resolucao + 90 end);
    if exists (select 1 from public.vitrine_retornos r where r.id_retorno_origem = v_orig.id_retorno and r.status not in ('CONCLUIDO', 'CANCELADO')) then
      raise exception 'Este aparelho já tem um retorno em andamento.';
    end if;
    if exists (select 1 from public.vitrine_retornos r where r.id_retorno_origem = v_orig.id_retorno and r.tipo in ('TROCA', 'DEVOLUCAO') and r.status <> 'CANCELADO') then
      raise exception 'Este aparelho já foi trocado ou devolvido em outro retorno.';
    end if;
    select v_orig.id_venda as id_venda, v_orig.id_loja as id_loja, v_orig.cliente_nome as cliente_nome,
           v_orig.cliente_whatsapp as cliente_whatsapp, v_orig.id_vendedor as id_vendedor, v_orig.vendedor_nome as vendedor_nome
      into v_venda;
  else
    raise exception 'Escolha o aparelho vendido.';
  end if;

  if v_ate is null or v_ate < public.hoje_brasil() then
    raise exception 'A garantia da loja deste aparelho %. O retorno não pode ser aberto: faça um atendimento normal (OS).',
      case when v_ate is null then 'não existe' else 'venceu em ' || to_char(v_ate, 'DD/MM/YYYY') end;
  end if;
  if v_unid is null then
    raise exception 'O cadastro deste aparelho foi excluído do estoque.';
  end if;
  select x.status into v_status from public.vitrine_unidades x where x.id_unidade = v_unid for update;
  if v_status is distinct from 'VENDIDO' then
    raise exception 'Este aparelho não está como vendido no estoque.';
  end if;

  update public.contador_retornos_vitrine set ultimo = ultimo + 1 where user_id = v_conta returning ultimo into v_numero;
  if v_numero is null then
    insert into public.contador_retornos_vitrine (user_id, ultimo)
    values (v_conta, coalesce((select max(numero) from public.vitrine_retornos where user_id = v_conta), 0) + 1)
    on conflict (user_id) do update set ultimo = public.contador_retornos_vitrine.ultimo + 1
    returning ultimo into v_numero;
  end if;

  insert into public.vitrine_retornos
    (id_retorno, user_id, numero, id_loja, id_venda, id_item, id_retorno_origem, id_unidade, id_anuncio, id_vendedor, vendedor_nome,
     cliente_nome, cliente_whatsapp, aparelho, imei, valor_pago, garantia_ate, defeito_relatado, estado_entrada,
     acessorios_entrada, historico, criado_por)
  values
    (v_id, v_conta, v_numero, v_venda.id_loja, v_venda.id_venda, nullif(p_dados ->> 'id_item', '')::uuid,
     nullif(p_dados ->> 'id_retorno_origem', '')::uuid, v_unid, v_anuncio, v_venda.id_vendedor, v_venda.vendedor_nome,
     v_venda.cliente_nome, v_venda.cliente_whatsapp, coalesce(nullif(v_aparelho, ''), 'Aparelho'), v_imei, coalesce(v_valor, 0), v_ate,
     v_defeito, left(nullif(btrim(p_dados ->> 'estado_entrada'), ''), 1000), left(nullif(btrim(p_dados ->> 'acessorios_entrada'), ''), 300),
     public.historico_retorno('Retorno aberto: ' || left(v_defeito, 200)), v_autor);

  update public.vitrine_unidades set status = 'GARANTIA', atualizado_em = now() where id_unidade = v_unid;
  return jsonb_build_object('id_retorno', v_id, 'numero', v_numero);
end;
$$;
revoke all on function public.abrir_retorno_vitrine(jsonb) from public, anon;
grant execute on function public.abrir_retorno_vitrine(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Andamento: CONSERTO, PRONTO, ENTREGAR, CANCELAR, OBSERVACAO
-- p_dados: {solucao?, texto?, motivo?}
-- ---------------------------------------------------------------------
create or replace function public.avancar_retorno_vitrine(p_id uuid, p_acao text, p_dados jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  r       public.vitrine_retornos;
  v_texto text;
  v_solucao text := left(nullif(btrim(coalesce(p_dados ->> 'solucao', '')), ''), 1000);
begin
  perform public.exigir_permissao_aparelhos();
  select * into r from public.vitrine_retornos where id_retorno = p_id and user_id = v_conta for update;
  if not found then
    raise exception 'Retorno não encontrado.';
  end if;
  if r.status in ('CONCLUIDO', 'CANCELADO') and p_acao <> 'OBSERVACAO' then
    raise exception 'Este retorno já foi encerrado.';
  end if;

  if p_acao = 'CONSERTO' then
    if r.status = 'ABERTO' then
      update public.vitrine_retornos set tipo = 'CONSERTO', status = 'EM_CONSERTO',
             historico = historico || public.historico_retorno('Enviado para conserto (cliente aguarda)')
       where id_retorno = p_id;
    elsif r.status = 'AGUARDANDO_DESTINO' then
      update public.vitrine_retornos set status = 'EM_CONSERTO',
             historico = historico || public.historico_retorno('Aparelho da loja enviado para conserto')
       where id_retorno = p_id;
    else
      raise exception 'O aparelho já está em conserto.';
    end if;

  elsif p_acao = 'PRONTO' then
    if r.status <> 'EM_CONSERTO' then
      raise exception 'O aparelho não está em conserto.';
    end if;
    update public.vitrine_retornos
       set status = case when r.tipo = 'CONSERTO' then 'AGUARDANDO_RETIRADA' else 'AGUARDANDO_DESTINO' end,
           solucao = coalesce(v_solucao, solucao),
           historico = historico || public.historico_retorno('Conserto pronto' || coalesce(': ' || v_solucao, ''))
     where id_retorno = p_id;

  elsif p_acao = 'ENTREGAR' then
    if r.status <> 'AGUARDANDO_RETIRADA' then
      raise exception 'O conserto ainda não está pronto para entregar.';
    end if;
    update public.vitrine_retornos
       set status = 'CONCLUIDO', concluido_em = now(), solucao = coalesce(v_solucao, solucao),
           historico = historico || public.historico_retorno('Aparelho entregue ao cliente')
     where id_retorno = p_id;
    update public.vitrine_unidades set status = 'VENDIDO', atualizado_em = now() where id_unidade = r.id_unidade and status = 'GARANTIA';

  elsif p_acao = 'CANCELAR' then
    if r.status <> 'ABERTO' then
      raise exception 'Só dá para cancelar o retorno antes de qualquer andamento.';
    end if;
    v_texto := left(nullif(btrim(coalesce(p_dados ->> 'motivo', '')), ''), 300);
    if v_texto is null or length(v_texto) < 3 then
      raise exception 'Informe o motivo do cancelamento.';
    end if;
    update public.vitrine_retornos
       set status = 'CANCELADO', concluido_em = now(),
           historico = historico || public.historico_retorno('Retorno cancelado: ' || v_texto)
     where id_retorno = p_id;
    update public.vitrine_unidades set status = 'VENDIDO', atualizado_em = now() where id_unidade = r.id_unidade and status = 'GARANTIA';

  elsif p_acao = 'OBSERVACAO' then
    v_texto := left(nullif(btrim(coalesce(p_dados ->> 'texto', '')), ''), 500);
    if v_texto is null then
      raise exception 'Escreva a observação.';
    end if;
    update public.vitrine_retornos set historico = historico || public.historico_retorno(v_texto) where id_retorno = p_id;

  else
    raise exception 'Ação inválida.';
  end if;
end;
$$;
revoke all on function public.avancar_retorno_vitrine(uuid, text, jsonb) from public, anon;
grant execute on function public.avancar_retorno_vitrine(uuid, text, jsonb) to authenticated;

-- Pagamentos de um valor a receber (mesmas regras da venda). Devolve {pagamentos, taxas, formas}.
create or replace function public.validar_pagamentos_vitrine(p_pagamentos jsonb, p_receber numeric)
returns jsonb
language plpgsql
immutable
as $$
declare
  it      jsonb;
  v_valor numeric;
  v_pagos numeric := 0;
  v_taxas numeric := 0;
  v_pags  jsonb := '[]'::jsonb;
  v_formas text[] := '{}';
begin
  if jsonb_typeof(p_pagamentos) = 'array' then
    if jsonb_array_length(p_pagamentos) > 4 then
      raise exception 'No máximo 4 formas de pagamento.';
    end if;
    for it in select value from jsonb_array_elements(p_pagamentos) loop
      v_valor := public.valor_reais(it -> 'valor');
      if v_valor is null or v_valor <= 0 then
        continue;
      end if;
      if coalesce(length(btrim(it ->> 'forma')), 0) not between 1 and 50 then
        raise exception 'Informe a forma de cada pagamento.';
      end if;
      declare
        v_tx  numeric := coalesce(public.valor_reais(it -> 'valor_taxa'), 0);
        v_par integer := coalesce(nullif(it ->> 'parcelas', '')::integer, 1);
        v_pct numeric := coalesce(public.valor_reais(it -> 'taxa_percentual'), 0);
        v_rep numeric := coalesce(public.valor_reais(it -> 'taxa_repassada'), 0);
      begin
        if v_tx < 0 or v_tx > v_valor or v_par < 1 or v_par > 24 or v_pct < 0 or v_pct > 100
           or v_rep < 0 or v_rep > v_valor or (v_rep > 0 and v_tx > 0) then
          raise exception 'Taxa ou parcelas inválidas no pagamento.';
        end if;
        v_pagos := v_pagos + v_valor;
        v_taxas := v_taxas + v_tx;
        v_formas := v_formas || (btrim(it ->> 'forma') || case when v_par > 1 then format(' (%sx)', v_par) else '' end);
        v_pags := v_pags || jsonb_build_object(
          'forma', btrim(it ->> 'forma'), 'valor', v_valor, 'parcelas', v_par, 'taxa_percentual', v_pct,
          'valor_taxa', v_tx, 'valor_liquido', v_valor - v_tx, 'taxa_repassada', v_rep,
          'maquininha', left(nullif(btrim(it ->> 'maquininha'), ''), 60));
      end;
    end loop;
  end if;
  if abs(v_pagos - greatest(p_receber, 0)) > 0.01 then
    raise exception 'Os pagamentos (R$ %) precisam somar o valor a receber (R$ %).',
      to_char(v_pagos, 'FM999999990.00'), to_char(greatest(p_receber, 0), 'FM999999990.00');
  end if;
  return jsonb_build_object('pagamentos', v_pags, 'taxas', v_taxas, 'formas', array_to_string(v_formas, ' + '));
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Troca por outro aparelho
-- p_dados: {id_unidade_nova, valor (preço do novo), credito (valor do aparelho que voltou), garantia_dias,
--           garantia_fabricante, pagamentos [...] (se o cliente paga), forma_diferenca (se a loja paga)}
-- ---------------------------------------------------------------------
create or replace function public.trocar_retorno_vitrine(p_id uuid, p_dados jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta   uuid := public.conta_atual();
  r         public.vitrine_retornos;
  u         record;
  v_caixa   uuid;
  v_valor   numeric := public.valor_reais(p_dados -> 'valor');
  v_credito numeric := public.valor_reais(p_dados -> 'credito');
  v_dif     numeric;
  v_dias    integer;
  v_fab     boolean;
  v_pag     jsonb;
  v_forma   text;
  v_custo_orig numeric;
  v_hoje    date := public.hoje_brasil();
begin
  perform public.exigir_permissao_aparelhos();
  select * into r from public.vitrine_retornos where id_retorno = p_id and user_id = v_conta for update;
  if not found then
    raise exception 'Retorno não encontrado.';
  end if;
  if r.status not in ('ABERTO', 'EM_CONSERTO', 'AGUARDANDO_RETIRADA') or r.tipo in ('TROCA', 'DEVOLUCAO') then
    raise exception 'Este retorno não pode mais ser resolvido com troca.';
  end if;
  if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
    raise exception 'Informe o valor do aparelho novo.';
  end if;
  if v_credito is null or v_credito < 0 or v_credito > 9999999 then
    raise exception 'Informe quanto vale o aparelho que voltou.';
  end if;
  begin
    v_dias := coalesce(nullif(p_dados ->> 'garantia_dias', '')::integer, 0);
    v_fab := coalesce((p_dados ->> 'garantia_fabricante')::boolean, false);
  exception when others then
    raise exception 'Garantia inválida.';
  end;
  if v_dias < 0 or v_dias > 3650 then
    raise exception 'Garantia inválida (de 0 a 3650 dias).';
  end if;

  -- Aparelho novo: disponível numa loja do mesmo caixa
  if r.id_loja is not null then
    select l.id_caixa into v_caixa from public.lojas l where l.id_loja = r.id_loja;
  end if;
  select x.id_unidade, x.imei, x.custo, x.status, a.marca, a.modelo, a.armazenamento, a.cor, la.id_caixa as caixa_anuncio
    into u
    from public.vitrine_unidades x
    join public.vitrine_anuncios a on a.id_anuncio = x.id_anuncio
    left join public.lojas la on la.id_loja = a.id_loja
   where x.id_unidade = nullif(p_dados ->> 'id_unidade_nova', '')::uuid and x.user_id = v_conta
     for update of x;
  if not found then
    raise exception 'Escolha o aparelho novo no estoque.';
  end if;
  if u.status <> 'DISPONIVEL' then
    raise exception 'O aparelho % não está mais disponível. Recarregue a tela.', u.modelo;
  end if;
  if v_caixa is not null and u.caixa_anuncio is not null and u.caixa_anuncio <> v_caixa then
    raise exception 'O aparelho % é de uma loja com caixa separado.', u.modelo;
  end if;

  v_dif := v_valor - v_credito;
  if v_dif > 0 then
    v_pag := public.validar_pagamentos_vitrine(p_dados -> 'pagamentos', v_dif);
  else
    v_pag := jsonb_build_object('pagamentos', '[]'::jsonb, 'taxas', 0, 'formas', '');
    if v_dif < 0 then
      v_forma := left(nullif(btrim(p_dados ->> 'forma_diferenca'), ''), 50);
      if v_forma is null then
        raise exception 'Informe como a loja vai pagar a diferença ao cliente.';
      end if;
    end if;
  end if;

  select x.custo into v_custo_orig from public.vitrine_unidades x where x.id_unidade = r.id_unidade;
  update public.vitrine_unidades set status = 'VENDIDO', atualizado_em = now() where id_unidade = u.id_unidade;
  if r.status = 'AGUARDANDO_RETIRADA' then
    r.status := 'AGUARDANDO_DESTINO';
  end if;

  update public.vitrine_retornos
     set tipo = 'TROCA',
         status = case when r.status = 'EM_CONSERTO' then 'EM_CONSERTO' else 'AGUARDANDO_DESTINO' end,
         id_unidade_nova = u.id_unidade,
         troca_aparelho = btrim(concat_ws(' ', u.marca, u.modelo, u.armazenamento, u.cor)),
         troca_imei = u.imei,
         troca_valor = v_valor,
         troca_credito = v_credito,
         troca_garantia_dias = v_dias,
         troca_garantia_fabricante = v_fab,
         troca_garantia_ate = case when v_dias > 0 then v_hoje + v_dias end,
         diferenca = v_dif,
         pagamentos = v_pag -> 'pagamentos',
         forma_pagamento = coalesce(nullif(v_pag ->> 'formas', ''), v_forma),
         valor_taxas = (v_pag ->> 'taxas')::numeric,
         data_resolucao = v_hoje,
         custo_unidade_original = coalesce(v_custo_orig, 0),
         custo_unidade_nova = u.custo,
         historico = historico || public.historico_retorno(format('Trocado por %s%s', u.modelo,
           case when v_dif > 0 then format(' (cliente pagou R$ %s)', to_char(v_dif, 'FM999999990.00'))
                when v_dif < 0 then format(' (loja pagou R$ %s)', to_char(-v_dif, 'FM999999990.00')) else '' end))
   where id_retorno = p_id;
end;
$$;
revoke all on function public.trocar_retorno_vitrine(uuid, jsonb) from public, anon;
grant execute on function public.trocar_retorno_vitrine(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Devolução do dinheiro (só administrador ou com a liberação dele)
-- p_dados: {valor, forma}
-- ---------------------------------------------------------------------
create or replace function public.devolver_retorno_vitrine(p_id uuid, p_dados jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  r       public.vitrine_retornos;
  v_valor numeric := public.valor_reais(p_dados -> 'valor');
  v_forma text := left(nullif(btrim(coalesce(p_dados ->> 'forma', '')), ''), 50);
  v_custo_orig numeric;
begin
  perform public.exigir_permissao_aparelhos();
  if not public.operador_e_admin() then
    raise exception 'Devolução de dinheiro só com a liberação de um administrador.' using errcode = '42501';
  end if;
  select * into r from public.vitrine_retornos where id_retorno = p_id and user_id = v_conta for update;
  if not found then
    raise exception 'Retorno não encontrado.';
  end if;
  if r.status not in ('ABERTO', 'EM_CONSERTO', 'AGUARDANDO_RETIRADA') or r.tipo in ('TROCA', 'DEVOLUCAO') then
    raise exception 'Este retorno não pode mais ser resolvido com devolução.';
  end if;
  if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
    raise exception 'Informe o valor devolvido ao cliente.';
  end if;
  if v_forma is null then
    raise exception 'Informe como o dinheiro foi devolvido.';
  end if;
  select x.custo into v_custo_orig from public.vitrine_unidades x where x.id_unidade = r.id_unidade;

  update public.vitrine_retornos
     set tipo = 'DEVOLUCAO',
         status = case when r.status = 'EM_CONSERTO' then 'EM_CONSERTO' else 'AGUARDANDO_DESTINO' end,
         valor_devolvido = v_valor,
         forma_pagamento = v_forma,
         data_resolucao = public.hoje_brasil(),
         custo_unidade_original = coalesce(v_custo_orig, 0),
         historico = historico || public.historico_retorno(format('Dinheiro devolvido ao cliente: R$ %s (%s)', to_char(v_valor, 'FM999999990.00'), v_forma))
   where id_retorno = p_id;
end;
$$;
revoke all on function public.devolver_retorno_vitrine(uuid, jsonb) from public, anon;
grant execute on function public.devolver_retorno_vitrine(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Destino do aparelho que ficou com a loja
-- p_dados: {destino: ESTOQUE|REVITRINE|REPASSE, valor (revitrine/repasse), defeito (revitrine/repasse)}
-- ---------------------------------------------------------------------
create or replace function public.destino_retorno_vitrine(p_id uuid, p_dados jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta   uuid := public.conta_atual();
  r         public.vitrine_retornos;
  a         public.vitrine_anuncios;
  v_destino text := upper(coalesce(p_dados ->> 'destino', ''));
  v_valor   numeric := public.valor_reais(p_dados -> 'valor');
  v_defeito text := left(nullif(btrim(coalesce(p_dados ->> 'defeito', '')), ''), 500);
  v_novo    uuid;
begin
  perform public.exigir_permissao_aparelhos();
  select * into r from public.vitrine_retornos where id_retorno = p_id and user_id = v_conta for update;
  if not found then
    raise exception 'Retorno não encontrado.';
  end if;
  if r.tipo not in ('TROCA', 'DEVOLUCAO') or r.status not in ('AGUARDANDO_DESTINO', 'EM_CONSERTO') then
    raise exception 'O destino só é escolhido quando o aparelho fica com a loja (troca ou devolução).';
  end if;
  if v_destino not in ('ESTOQUE', 'REVITRINE', 'REPASSE') then
    raise exception 'Escolha o destino do aparelho.';
  end if;
  select * into a from public.vitrine_anuncios where id_anuncio = (select x.id_anuncio from public.vitrine_unidades x where x.id_unidade = r.id_unidade);
  if not found then
    raise exception 'O cadastro deste aparelho foi excluído do estoque.';
  end if;

  if v_destino = 'ESTOQUE' then
    update public.vitrine_unidades set status = 'DISPONIVEL', atualizado_em = now() where id_unidade = r.id_unidade;
  else
    if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
      raise exception 'Informe o valor %.', case when v_destino = 'REPASSE' then 'de repasse' else 'de venda na vitrine' end;
    end if;
    if v_defeito is null or length(v_defeito) < 3 then
      raise exception 'Informe o defeito do aparelho (aparece na vitrine%).', case when v_destino = 'REVITRINE' then ' e no termo da venda' else '' end;
    end if;
    insert into public.vitrine_anuncios
      (user_id, id_loja, marca, modelo, armazenamento, cor, condicao, descricao, acessorios, observacao_interna,
       valor_cliente, venda_lojista, valor_lojista, visivel, defeito, repasse)
    values
      (v_conta, a.id_loja, a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.descricao, a.acessorios,
       format('Voltou no retorno em garantia R%s (%s).', lpad(r.numero::text, 4, '0'), r.cliente_nome),
       v_valor, v_destino = 'REPASSE', case when v_destino = 'REPASSE' then v_valor end, true, v_defeito, v_destino = 'REPASSE')
    returning id_anuncio into v_novo;
    update public.vitrine_unidades set id_anuncio = v_novo, status = 'DISPONIVEL', atualizado_em = now() where id_unidade = r.id_unidade;
  end if;

  update public.vitrine_retornos
     set destino = v_destino, id_anuncio_destino = coalesce(v_novo, a.id_anuncio),
         valor_destino = case when v_destino = 'ESTOQUE' then null else v_valor end,
         defeito_destino = case when v_destino = 'ESTOQUE' then null else v_defeito end,
         status = 'CONCLUIDO', concluido_em = now(),
         historico = historico || public.historico_retorno(case v_destino
           when 'ESTOQUE' then 'Aparelho voltou ao estoque'
           when 'REVITRINE' then format('Aparelho voltou à vitrine por R$ %s com defeito informado', to_char(v_valor, 'FM999999990.00'))
           else format('Aparelho foi para repasse (lojistas) por R$ %s', to_char(v_valor, 'FM999999990.00')) end)
   where id_retorno = p_id;
end;
$$;
revoke all on function public.destino_retorno_vitrine(uuid, jsonb) from public, anon;
grant execute on function public.destino_retorno_vitrine(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Custos do retorno (só quem vê custos). Substitui a lista: [{descricao, valor (vazio = pendente), data}]
-- ---------------------------------------------------------------------
create or replace function public.custos_retorno_vitrine(p_id uuid, p_custos jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  r       public.vitrine_retornos;
  it      jsonb;
  v_valor numeric;
  v_data  date;
  v_lista jsonb := '[]'::jsonb;
begin
  perform public.exigir_permissao_aparelhos();
  if not public.pode_ver_custos() then
    raise exception 'Lançar custos só com acesso ao financeiro.' using errcode = '42501';
  end if;
  select * into r from public.vitrine_retornos where id_retorno = p_id and user_id = v_conta for update;
  if not found then
    raise exception 'Retorno não encontrado.';
  end if;
  if r.status = 'CANCELADO' then
    raise exception 'Este retorno foi cancelado.';
  end if;
  if jsonb_typeof(p_custos) <> 'array' or jsonb_array_length(p_custos) > 30 then
    raise exception 'Lista de custos inválida.';
  end if;
  for it in select value from jsonb_array_elements(p_custos) loop
    if coalesce(length(btrim(it ->> 'descricao')), 0) not between 1 and 120 then
      raise exception 'Informe a descrição de cada custo.';
    end if;
    v_valor := public.valor_reais(it -> 'valor');
    if v_valor is not null and (v_valor <= 0 or v_valor > 999999) then
      raise exception 'Valor de custo inválido.';
    end if;
    begin
      v_data := coalesce(nullif(it ->> 'data', '')::date, public.hoje_brasil());
    exception when others then
      raise exception 'Data de custo inválida.';
    end;
    if v_data > public.hoje_brasil() then
      raise exception 'A data do custo não pode ser no futuro.';
    end if;
    v_lista := v_lista || jsonb_build_object(
      'id', coalesce(nullif(it ->> 'id', ''), gen_random_uuid()::text),
      'descricao', btrim(it ->> 'descricao'),
      'valor', v_valor,
      'data', v_data);
  end loop;
  update public.vitrine_retornos
     set custos = v_lista,
         historico = historico || public.historico_retorno('Custos atualizados')
   where id_retorno = p_id;
end;
$$;
revoke all on function public.custos_retorno_vitrine(uuid, jsonb) from public, anon;
grant execute on function public.custos_retorno_vitrine(uuid, jsonb) to authenticated;

grant execute on function public.consultar_vitrine(text, uuid) to anon, authenticated;
revoke all on function public.validar_pagamentos_vitrine(jsonb, numeric) from public, anon, authenticated;
revoke all on function public.tg_vitrine_item_defeito() from public, anon, authenticated;
revoke all on function public.tg_vitrine_item_com_retorno() from public, anon, authenticated;
revoke all on function public.tg_vitrine_venda_com_retorno() from public, anon, authenticated;

notify pgrst, 'reload schema';
