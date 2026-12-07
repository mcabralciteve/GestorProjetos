-- Reserva de viaturas: outras pessoas (registadas na app) que vão na viatura.
-- Acrescenta uma coluna; os pedidos existentes ficam com a lista vazia. Pode correr-se mais do que uma vez.
alter table public.reservas_viatura
  add column if not exists participantes jsonb not null default '[]'::jsonb;
comment on column public.reservas_viatura.participantes is
  'Outras pessoas que vão na viatura: [{id, nome}]. Vão em conhecimento no email do pedido.';
