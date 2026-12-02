-- Grupo de cada producto (p. ej. Equipamiento, Merchandising, Complementos): la tienda
-- los enseña agrupados, con una pestaña por grupo y otra con todos. Sin grupo = "Otros".
alter table public.market_items add column if not exists category text
  check (category is null or char_length(category) between 1 and 40);
