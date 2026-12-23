ALTER FUNCTION financeiro.sync_payout_broker() SET search_path = pg_catalog;
ALTER FUNCTION public.registrar_horario_lancamento() SET search_path = pg_catalog;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
