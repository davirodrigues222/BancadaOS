-- =====================================================================
-- Aparelhos à venda: "Sem estoque" (pausa)
--
-- Requer 20261209120000_vitrine_retornos.sql. Pode ser executada de novo sem perder dados.
--
-- Marcar um aparelho como "Sem estoque" passa as unidades disponíveis para SEM_ESTOQUE: elas ficam guardadas
-- (IMEI, custo, bateria), mas o aparelho conta como 0 disponível. Ele vai para Esgotados, sai das vitrines
-- e não aparece para vender nem para troca de garantia (tudo isso só aceita unidade DISPONIVEL).
-- "Voltar ao estoque" devolve essas unidades para DISPONIVEL.
-- =====================================================================

alter table public.vitrine_unidades drop constraint if exists vitrine_unidades_status_check;
alter table public.vitrine_unidades add constraint vitrine_unidades_status_check
  check (status in ('DISPONIVEL', 'VENDIDO', 'GARANTIA', 'SEM_ESTOQUE'));

-- p_sem_estoque = true: pausa as unidades disponíveis; false: volta as pausadas ao estoque. Devolve quantas mudaram.
create or replace function public.estoque_anuncio_vitrine(p_id_anuncio uuid, p_sem_estoque boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_qtd   integer;
begin
  perform public.exigir_permissao_aparelhos();
  if not exists (select 1 from public.vitrine_anuncios a where a.id_anuncio = p_id_anuncio and a.user_id = v_conta) then
    raise exception 'Aparelho não encontrado.';
  end if;
  update public.vitrine_unidades
     set status = case when p_sem_estoque then 'SEM_ESTOQUE' else 'DISPONIVEL' end, atualizado_em = now()
   where id_anuncio = p_id_anuncio and user_id = v_conta
     and status = case when p_sem_estoque then 'DISPONIVEL' else 'SEM_ESTOQUE' end;
  get diagnostics v_qtd = row_count;
  if v_qtd = 0 then
    raise exception '%', case when p_sem_estoque then 'Este aparelho não tem unidade disponível.'
                              else 'Este aparelho não tem unidade marcada como sem estoque.' end;
  end if;
  update public.vitrine_anuncios set atualizado_em = now() where id_anuncio = p_id_anuncio;
  return v_qtd;
end;
$$;
revoke all on function public.estoque_anuncio_vitrine(uuid, boolean) from public, anon;
grant execute on function public.estoque_anuncio_vitrine(uuid, boolean) to authenticated;

-- Excluir: aparelho com unidades disponíveis ou sem estoque (nunca vendidas) continua podendo ser excluído
create or replace function public.excluir_anuncio_vitrine(p_id_anuncio uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_fotos text[];
begin
  perform public.exigir_permissao_aparelhos();
  if not exists (select 1 from public.vitrine_anuncios a where a.id_anuncio = p_id_anuncio and a.user_id = v_conta) then
    raise exception 'Aparelho não encontrado.';
  end if;
  if exists (select 1 from public.vitrine_unidades u where u.id_anuncio = p_id_anuncio and u.status not in ('DISPONIVEL', 'SEM_ESTOQUE')) then
    raise exception 'Este aparelho já teve unidade vendida e não pode ser excluído. Para tirá-lo da vitrine, use "Esconder da vitrine".';
  end if;
  select coalesce(array_agg(f.caminho), '{}') into v_fotos from public.vitrine_fotos f where f.id_anuncio = p_id_anuncio;
  delete from public.vitrine_anuncios where id_anuncio = p_id_anuncio and user_id = v_conta;
  return v_fotos;
end;
$$;
revoke all on function public.excluir_anuncio_vitrine(uuid) from public, anon;
grant execute on function public.excluir_anuncio_vitrine(uuid) to authenticated;

-- Lista do estoque: quantas unidades estão sem estoque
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
         a.revisar, a.defeito, a.repasse,
         coalesce(u.sem_estoque, 0) as sem_estoque
    from public.vitrine_anuncios a
    left join public.lojas l on l.id_loja = a.id_loja
    left join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL')  as disponiveis,
             count(*) filter (where x.status = 'VENDIDO')     as vendidas,
             count(*) filter (where x.status = 'GARANTIA')    as em_garantia,
             count(*) filter (where x.status = 'SEM_ESTOQUE') as sem_estoque,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max,
             sum(x.custo) filter (where x.status = 'DISPONIVEL')   as custo_disponiveis
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u on true
   where a.user_id = public.conta_atual();
revoke all on public.vitrine_anuncios_lista from anon;
grant select on public.vitrine_anuncios_lista to authenticated;

notify pgrst, 'reload schema';
